// Reads every connected company and adds it all up.
import { PROVIDERS, connected, scrub } from "./providers.js";
import { noteTotals, reportRows, round } from "./store.js";
import { MORE } from "./providers.js";

const DAY = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 10);
const sum = (rows) => round(rows.reduce((a, r) => a + r.usd, 0));
export const lastMonthStart = (now) => { const d = new Date(now); return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)); };

/** Ask every connected company. One that fails keeps its last good numbers and says what went wrong. */
export async function refresh({ env, store, now = Date.now(), fetchImpl = fetch }) {
  const { data } = store, since = lastMonthStart(now), today = iso(now);
  await Promise.all(PROVIDERS.filter((p) => p.read && connected(p, env)).map(async (p) => {
    try {
      const r = await p.read(env, { since, now, fetchImpl });
      data.seen[p.id] = { at: now, days: r.monthTotals ? noteTotals(data, p.id, r.monthTotals, today) : squash(r.days), balance: r.balance, monthTotals: r.monthTotals || null, monthModels: r.monthModels || null, note: r.note || "", error: "" };
    } catch (e) { data.seen[p.id] = { ...(data.seen[p.id] || { at: 0, days: [], balance: null }), error: scrub(e.message, env), failedAt: now }; }
  }));
  store.save();
}
function squash(days) { const m = {}; for (const d of days) { const k = `${d.date}|${d.model}`; m[k] = (m[k] || 0) + d.usd; } return Object.entries(m).map(([k, usd]) => { const i = k.indexOf("|"); return { date: k.slice(0, i), model: k.slice(i + 1), usd: round(usd) }; }); }

/** Every company on the tab: the built-in ones, the ones you added, and any other name your apps have reported under. */
export function companies(data) {
  const all = [...PROVIDERS], have = new Set(all.map((p) => p.id));
  for (const c of data.custom || []) if (!have.has(c.id)) { have.add(c.id); all.push({ id: c.id, name: c.name, company: c.name, needs: [], buyUrl: c.buyUrl || "", custom: true, note: "Fills in from your own apps' reports." }); }
  for (const r of reportRows(data)) if (r.provider && !have.has(r.provider)) { have.add(r.provider); const known = MORE.find((m) => m.id === r.provider), name = known?.name || (r.provider === "other" ? "Other" : r.provider); all.push({ id: r.provider, name, company: name, needs: [], buyUrl: known?.buyUrl || "", custom: true, note: r.provider === "other" ? "Spending your apps couldn't put a company's name to." : "Your apps reported under this name." }); }
  return all;
}
const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
/** Add a company of your own. It fills in from your apps' reports (under its id) and a balance you type. */
export function addCompany({ store, name, buyUrl, pick }) {
  // One from the ready-made list: it keeps the id your apps report under.
  if (pick) { const m = MORE.find((x) => x.id === String(pick)); if (!m) throw new Error("Not on the list"); const l = (store.data.custom ||= []); if (companies(store.data).some((p) => p.id === m.id && !p.custom) || l.some((c) => c.id === m.id)) throw new Error("That one is already on the tab"); l.push({ id: m.id, name: m.name, buyUrl: m.buyUrl }); delete (store.data.hidden ||= {})[m.id]; store.save(); return m.id; }
  const n = String(name || "").replace(/[^\w .&+'-]/g, "").trim().slice(0, 30), id = slug(n), list = (store.data.custom ||= []);
  if (!id) throw new Error("Give it a name");
  if (companies(store.data).some((p) => p.id === id || p.name.toLowerCase() === n.toLowerCase())) throw new Error("That one is already on the tab");
  if (list.length >= 30) throw new Error("That's the most companies you can add");
  let link = ""; if (buyUrl) { try { const u = new URL(String(buyUrl).trim()); if (u.protocol !== "https:") throw 0; link = u.href.slice(0, 300); } catch { throw new Error("The link has to start with https://"); } }
  list.push({ id, name: n, buyUrl: link }); store.save(); return id;
}
/** Take one you added off the tab. What it already cost stays counted. */
export function removeCompany({ store, id }) {
  const list = store.data.custom || [], i = list.findIndex((c) => c.id === id); if (i < 0) throw new Error("No such company");
  list.splice(i, 1); delete store.data.typed[id]; delete (store.data.hidden ||= {})[id]; store.save();
}
/** Hide a company you don't use, or bring it back. One that has cost you something this month always shows. */
export function setHidden({ store, id, hidden }) {
  if (!companies(store.data).some((p) => p.id === id)) throw new Error("No such company");
  const h = (store.data.hidden ||= {}); if (hidden) h[id] = true; else delete h[id]; store.save();
}

/** Everything the page shows. Never holds a key. */
export function summary({ env, store, now = Date.now(), settings }) {
  const { data } = store, today = iso(now), month = today.slice(0, 7), last = lastMonthStart(now).slice(0, 7), reports = reportRows(data);
  const start = iso(now - 29 * DAY), days = {}; for (let t = now - 29 * DAY; iso(t) <= today; t += DAY) days[iso(t)] = {};
  const models = {};
  const list = companies(data).map((p) => {
    const on = connected(p, env), s = on ? data.seen[p.id] : null, mine = reports.filter((r) => r.provider === p.id);
    // The company's own numbers win. What your apps report only fills in where there are none, so nothing is counted twice.
    const rows = s ? s.days : mine, from = s ? "company" : mine.length ? "reports" : "none";
    const inMonth = (m) => (s?.monthTotals ? s.monthTotals[m] || 0 : sum(rows.filter((r) => r.date.startsWith(m))));
    for (const r of rows) if (r.date >= start && days[r.date]) days[r.date][p.id] = round((days[r.date][p.id] || 0) + r.usd);
    const byModel = s?.monthModels ? s.monthModels[month] || [] : rows.filter((r) => r.date.startsWith(month));
    for (const r of byModel) if (r.usd > 0) { const k = `${p.id}|${r.model || "Other"}`; models[k] = round((models[k] || 0) + r.usd); }
    let balance = s?.balance ? { usd: round(s.balance.usd), exact: true } : null; const typed = data.typed[p.id];
    if (!balance && typed && !p.billedAfter) balance = { usd: round(typed.usd - Math.max(0, sum(rows.filter((r) => r.date >= typed.date)) - typed.spentThatDay)), exact: false, date: typed.date };
    const spent = round(inMonth(month));
    return { id: p.id, name: p.name, company: p.company, custom: Boolean(p.custom), added: (data.custom || []).some((c) => c.id === p.id), billedAfter: Boolean(p.billedAfter), hidden: Boolean(data.hidden?.[p.id]) && !(spent > 0), canRead: Boolean(p.read), connected: on, needs: on ? [] : p.needs, keyHelp: p.keyHelp || "", keyUrl: p.keyUrl || "", buyUrl: p.buyUrl,
      buyHere: Boolean(p.buy) && on && settings.buying, month: round(inMonth(month)), lastMonth: round(inMonth(last)), today: sum(rows.filter((r) => r.date === today)), from, balance, low: Boolean(balance && balance.usd < settings.lowAt),
      note: s?.note || (on ? "" : p.note || ""), error: s?.error || "", at: s?.at || 0, never: Boolean(s && !s.at) };
  });
  const apps = {}; for (const r of reports) if (r.app && r.date.startsWith(month)) apps[r.app] = round((apps[r.app] || 0) + r.usd);
  const total = round(list.reduce((a, p) => a + p.month, 0)), dom = Number(today.slice(8)), len = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  return { more: MORE.filter((m) => !list.some((p) => p.id === m.id)).map(({ id, name, kind }) => ({ id, name, kind })), now, today, month, total, lastMonth: round(list.reduce((a, p) => a + p.lastMonth, 0)), pace: dom >= 3 && dom < len - 1 ? round((total / dom) * len) : null, list, days: Object.entries(days).map(([date, by]) => ({ date, by })),
    models: Object.entries(models).map(([k, usd]) => { const i = k.indexOf("|"); return { provider: k.slice(0, i), model: k.slice(i + 1), usd }; }).sort((a, b) => b.usd - a.usd).slice(0, 40), apps: Object.entries(apps).map(([app, usd]) => ({ app, usd })).sort((a, b) => b.usd - a.usd),
    buys: data.buys.slice(-20).reverse(), buying: settings.buying, maxOnce: settings.maxOnce, maxDay: settings.maxDay, demo: settings.demo };
}
/** "I have $X there right now", for the companies that won't say. */
export function typeBalance({ env, store, id, usd, now = Date.now(), settings }) {
  const p = summary({ env, store, now, settings }).list.find((x) => x.id === id), n = Number(usd);
  if (!p) throw new Error("No such company"); if (p.billedAfter && usd !== null) throw new Error(`${p.company} bills you after you use it, so there's no balance to set`); if (usd === null) delete store.data.typed[id];
  else { if (!Number.isFinite(n) || n < 0 || n > 1e6) throw new Error("Type an amount in dollars"); store.data.typed[id] = { usd: round(n), date: iso(now), spentThatDay: p.today }; }
  store.save();
}
