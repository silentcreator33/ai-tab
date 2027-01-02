// The AI companies. Each one knows how to read its own spending, and, where the company allows it, its balance and
// how to buy more. Everything comes back in US dollars, with days in UTC (the companies all bill by UTC day).
//
// read(env, ctx) -> { days: [{ date, usd, model }], balance: { usd } | null, monthTotals: { "YYYY-MM": usd } | undefined, note }
// buy(env, cents) -> { status: "bought" | "charging" | "checkout", url }
const TIMEOUT = 20_000;

/** One request. Never follows a redirect, so a key can't be carried to another address. */
async function call(url, { key, headers = {}, body, method, fetchImpl = fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(url, {
      method: method || (body ? "POST" : "GET"), redirect: "error", signal: AbortSignal.timeout(TIMEOUT),
      headers: { Accept: "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) { throw Object.assign(new Error(e?.name === "TimeoutError" ? "It took too long to answer." : "It couldn't be reached."), { unsure: true }); }
  const text = await res.text().catch(() => "");
  let data = null; try { data = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) {
    const said = data?.error?.message || data?.message || data?.detail || (typeof data?.error === "string" ? data.error : "");
    const why = res.status === 401 || res.status === 403 ? "It refused the key. Check that it's the right kind of key and has billing access." : `It answered with an error (${res.status}).`;
    throw Object.assign(new Error(`${why}${typeof said === "string" && said ? ` It said: ${said.slice(0, 200)}` : ""}`), { status: res.status, unsure: res.status >= 500 });
  }
  if (!data) throw Object.assign(new Error("It sent back something unreadable."), { unsure: true });
  return data;
}

const day = (t) => new Date(t).toISOString().slice(0, 10);
const num = (v) => { const n = Number(v); if (!Number.isFinite(n)) throw new Error("It sent an amount that isn't a number."); return n; };
const cents = (o) => num(o?.val ?? o ?? 0);
const MAX_PAGES = 12;

export const PROVIDERS = [
  {
    id: "claude", name: "Claude", company: "Anthropic", needs: ["ANTHROPIC_ADMIN_KEY"], buyUrl: "https://platform.claude.com/settings/billing", keyUrl: "https://platform.claude.com/settings/admin-keys",
    keyHelp: "An Admin key (starts with sk-ant-admin). Only accounts set up as an organization can make one; that's free, under Settings, Organization.",
    async read(env, { since, fetchImpl }) {
      const days = []; let page = "";
      for (let i = 0; i < MAX_PAGES; i++) {
        const q = new URLSearchParams({ starting_at: `${since}T00:00:00Z`, limit: "31" }); q.append("group_by[]", "description"); if (page) q.set("page", page);
        const d = await call(`https://api.anthropic.com/v1/organizations/cost_report?${q}`, { headers: { "x-api-key": env.ANTHROPIC_ADMIN_KEY, "anthropic-version": "2023-06-01" }, fetchImpl });
        // Amounts are in cents, as text: "123.45" is $1.23.
        for (const b of d.data || []) for (const r of b.results || []) days.push({ date: day(b.starting_at), usd: num(r.amount) / 100, model: r.model || r.description || "Other" });
        if (!d.has_more || !d.next_page) break; page = d.next_page;
      }
      return { days, balance: null };
    },
  },
  {
    id: "chatgpt", name: "ChatGPT", company: "OpenAI", needs: ["OPENAI_ADMIN_KEY"], buyUrl: "https://platform.openai.com/settings/organization/billing/overview", keyUrl: "https://platform.openai.com/settings/organization/admin-keys",
    keyHelp: "An Admin key (starts with sk-admin). A normal key can't read costs.",
    async read(env, { since, fetchImpl }) {
      const days = []; let page = "";
      for (let i = 0; i < MAX_PAGES; i++) {
        const q = new URLSearchParams({ start_time: String(Date.parse(`${since}T00:00:00Z`) / 1000), bucket_width: "1d", limit: "31" }); q.append("group_by[]", "line_item"); if (page) q.set("page", page);
        const d = await call(`https://api.openai.com/v1/organization/costs?${q}`, { key: env.OPENAI_ADMIN_KEY, fetchImpl });
        for (const b of d.data || []) for (const r of b.results || []) days.push({ date: day(b.start_time * 1000), usd: num(r.amount?.value ?? 0), model: r.model || String(r.line_item || "Other").split(",")[0] });
        if (!d.has_more || !d.next_page) break; page = d.next_page;
      }
      return { days, balance: null };
    },
  },
  {
    id: "grok", name: "Grok", company: "xAI", needs: ["XAI_MANAGEMENT_KEY", "XAI_TEAM_ID"], buyUrl: "https://console.x.ai/team/default/billing", keyUrl: "https://console.x.ai/team/default/management-keys",
    keyHelp: "A Management key, plus your team's ID (it's in the address bar of the xAI console). Give the key write access only if you want to buy from here.",
    async read(env, { since, now, fetchImpl }) {
      const base = `https://management-api.x.ai/v1/billing/teams/${encodeURIComponent(env.XAI_TEAM_ID)}`, key = env.XAI_MANAGEMENT_KEY;
      const [use, bill] = await Promise.all([
        call(`${base}/usage`, { key, fetchImpl, body: { analyticsRequest: { timeRange: { startTime: `${since} 00:00:00`, endTime: `${day(now + 864e5)} 00:00:00`, timezone: "Etc/GMT" }, timeUnit: "TIME_UNIT_DAY", values: [{ name: "usd", aggregation: "AGGREGATION_SUM" }], groupBy: ["description"], filters: [] } } }),
        call(`${base}/postpaid/invoice/preview`, { key, fetchImpl }),
      ]);
      const days = [];
      for (const s of use.timeSeries || []) for (const p of s.dataPoints || []) { const usd = num(p.values?.[0] ?? 0); if (usd) days.push({ date: day(p.timestamp), usd, model: s.group?.[0] || "Other" }); }
      // Credit you have is a negative number here, and what this month has used is counted apart from it.
      const c = bill.coreInvoice || {}, left = c.prepaidCredits ? (-cents(c.prepaidCredits) - Math.abs(cents(c.prepaidCreditsUsed))) / 100 : null;
      return { days, balance: left == null ? null : { usd: left }, note: use.limitReached ? "Too many rows to read at once, so some spending may be missing." : "" };
    },
    async buy(env, amount, { fetchImpl }) {
      const d = await call(`https://management-api.x.ai/v1/billing/teams/${encodeURIComponent(env.XAI_TEAM_ID)}/prepaid/top-up`, { key: env.XAI_MANAGEMENT_KEY, body: { amount: { val: String(amount) } }, fetchImpl });
      const s = String(d.change?.topupStatus || ""); if (/FAILED/.test(s)) throw new Error("xAI couldn't charge your saved card.");
      return { status: s === "SUCCEEDED" ? "bought" : "charging" };
    },
  },
  {
    id: "deepinfra", name: "DeepInfra", company: "DeepInfra", needs: ["DEEPINFRA_API_KEY"], buyUrl: "https://deepinfra.com/dash/billing", keyUrl: "https://deepinfra.com/dash/api_keys",
    keyHelp: "A normal DeepInfra key. The same key that runs models can read billing and add funds, so treat it like a card.",
    async read(env, { since, now, fetchImpl }) {
      const key = env.DEEPINFRA_API_KEY, ym = (d) => d.slice(0, 7).replace("-", ".");
      const [use, acct] = await Promise.all([
        call(`https://api.deepinfra.com/payment/usage?from=${ym(since)}&to=${ym(day(now))}`, { key, fetchImpl }),
        call("https://api.deepinfra.com/payment/checklist?compute_owed=true", { key, fetchImpl }),
      ]);
      // Whole months only, in cents. Days are worked out from how the month's total moves between looks (store.js).
      const monthTotals = {}, monthModels = {};
      for (const m of use.months || []) { const k = m.period.replace(".", "-"); monthTotals[k] = num(m.total_cost) / 100; monthModels[k] = (m.items || []).map((i) => ({ model: i.model?.model_name || "Other", usd: num(i.cost) / 100 })); }
      // Money ready to spend is a negative balance, in dollars; "recent" is used but not billed yet.
      const left = -(num(acct.stripe_balance) + Math.max(0, num(acct.recent ?? 0)));
      return { days: [], monthTotals, monthModels, balance: { usd: left }, note: acct.suspended ? `Your account is paused (${acct.suspend_reason || "no reason given"}).` : "" };
    },
    async buy(env, amount, { fetchImpl }) {
      const d = await call("https://api.deepinfra.com/payment/funds", { key: env.DEEPINFRA_API_KEY, body: { amount }, fetchImpl });
      if (!d.checkout_url) return { status: "charging" };
      const u = new URL(d.checkout_url); if (u.protocol !== "https:" || u.hostname !== "checkout.stripe.com") throw Object.assign(new Error("DeepInfra sent a payment link that isn't Stripe's, so it wasn't opened."), { unsure: true });
      return { status: "checkout", url: u.href };
    },
  },
  {
    id: "openrouter", name: "OpenRouter", company: "OpenRouter", needs: ["OPENROUTER_MANAGEMENT_KEY"], buyUrl: "https://openrouter.ai/settings/credits", keyUrl: "https://openrouter.ai/settings/management-keys",
    keyHelp: "A Management key. Read-only is enough.",
    async read(env, { since, fetchImpl }) {
      const key = env.OPENROUTER_MANAGEMENT_KEY;
      const [cr, act] = await Promise.all([call("https://openrouter.ai/api/v1/credits", { key, fetchImpl }), call("https://openrouter.ai/api/v1/activity", { key, fetchImpl })]);
      const days = (act.data || []).map((r) => ({ date: String(r.date).slice(0, 10), usd: num(r.usage ?? 0), model: r.model || "Other" })).filter((r) => r.date >= since);
      return { days, balance: { usd: num(cr.data?.total_credits) - num(cr.data?.total_usage) }, note: "OpenRouter lists finished days from the last 30, so today shows up tomorrow." };
    },
  },
  // No way to ask these. They fill in from the calls your own apps report (see "Report from your own apps" in the README).
  { id: "gemini", name: "Gemini", company: "Google", needs: [], buyUrl: "https://aistudio.google.com/billing", note: "Google has no simple way to read this. It fills in from your own apps' reports." },
  // Meta bills each day for what was used: there are no credits to load, so no balance to type or run down.
  { id: "meta", name: "Meta AI", company: "Meta", needs: [], billedAfter: true, buyUrl: "https://dev.meta.ai/platform", note: "Meta has no published way to read this, so it fills in from your own apps' reports. Meta bills you each day for what you used: there's no balance to load." },
  { id: "subq", name: "SubQ", company: "SubQ", needs: [], buyUrl: "https://console.subq.ai", note: "SubQ has no published way to read this. It fills in from your own apps' reports." },
];

/**
 * Other AI companies, ready to add from the page in one tap. None of them gives a way to read spending that this
 * tab uses, so each fills in from your own apps' reports and the balance you type. The ids are the names Pushback
 * reports under, so its spending lands on the right line. Links go to each company's own console.
 */
export const MORE = [
  { id: "together", name: "Together AI", kind: "open", buyUrl: "https://api.together.ai/settings/billing" },
  { id: "fireworks", name: "Fireworks AI", kind: "open", buyUrl: "https://app.fireworks.ai" },
  { id: "groq", name: "Groq", kind: "open", buyUrl: "https://console.groq.com/settings/billing" },
  { id: "cerebras", name: "Cerebras", kind: "open", buyUrl: "https://cloud.cerebras.ai" },
  { id: "huggingface", name: "Hugging Face", kind: "open", buyUrl: "https://huggingface.co/settings/billing" },
  { id: "replicate", name: "Replicate", kind: "open", buyUrl: "https://replicate.com/account/billing" },
  { id: "novita", name: "Novita AI", kind: "open", buyUrl: "https://novita.ai" },
  { id: "hyperbolic", name: "Hyperbolic", kind: "open", buyUrl: "https://app.hyperbolic.ai" },
  { id: "sambanova", name: "SambaNova", kind: "open", buyUrl: "https://cloud.sambanova.ai" },
  { id: "nebius", name: "Nebius", kind: "open", buyUrl: "https://studio.nebius.com" },
  { id: "mistral", name: "Mistral", kind: "own", buyUrl: "https://console.mistral.ai" },
  { id: "cohere", name: "Cohere", kind: "own", buyUrl: "https://dashboard.cohere.com/billing" },
  { id: "perplexity", name: "Perplexity", kind: "own", buyUrl: "https://www.perplexity.ai/settings/api" },
];
export const byId = (id) => PROVIDERS.find((p) => p.id === id);
export const connected = (p, env) => p.needs.length > 0 && p.needs.every((k) => Boolean((env[k] || "").trim()));
/** Takes every key out of a message before anyone sees it. */
export function scrub(text, env) {
  let s = String(text || "");
  for (const p of PROVIDERS) for (const k of p.needs) { const v = (env[k] || "").trim(); if (v.length > 5) s = s.split(v).join("[key]"); }
  return s;
}
