// Reads every connected company and adds it all up.
import { PROVIDERS, connected, scrub } from "./providers.js";
import { noteTotals, reportRows, round } from "./store.js";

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

/** Everything the page shows. Never holds a key. */
export function summary({ env, store, now = Date.now(), settings }) {
  const { data } = store, today = iso(now), month = today.slice(0, 7), last = lastMonthStart(now).slice(0, 7), reports = reportRows(data);
  const start = iso(now - 29 * DAY), days = {}; for (let t = now - 29 * DAY; iso(t) <= today; t += DAY) days[iso(t)] = {};
  const models = {};
  const list = PROVIDERS.map((p) => {
    const on = connected(p, env), s = on ? data.seen[p.id] : null, mine = reports.filter((r) => r.provider === p.id);
    // The company's own numbers win. What your apps report only fills in where there are none, so nothing is counted twice.
    const rows = s ? s.days : mine, from = s ? "company" : mine.length ? "reports" : "none";
    const inMonth = (m) => (s?.monthTotals ? s.monthTotals[m] || 0 : sum(rows.filter((r) => r.date.startsWith(m))));
    for (const r of rows) if (r.date >= start && days[r.date]) days[r.date][p.id] = round((days[r.date][p.id] || 0) + r.usd);
    const byModel = s?.monthModels ? s.monthModels[month] || [] : rows.filter((r) => r.date.startsWith(month));
    for (const r of byModel) if (r.usd > 0) { const k = `${p.id}|${r.model || "Other"}`; models[k] = round((models[k] || 0) + r.usd); }
    let balance = s?.balance ? { usd: round(s.balance.usd), exact: true } : null; const typed = data.typed[p.id];
    if (!balance && typed) balance = { usd: round(typed.usd - Math.max(0, sum(rows.filter((r) => r.date >= typed.date)) - typed.spentThatDay)), exact: false, date: typed.date };
    return { id: p.id, name: p.name, company: p.company, canRead: Boolean(p.read), connected: on, needs: on ? [] : p.needs, keyHelp: p.keyHelp || "", keyUrl: p.keyUrl || "", buyUrl: p.buyUrl,
      buyHere: Boolean(p.buy) && on && settings.buying, month: round(inMonth(month)), lastMonth: round(inMonth(last)), today: sum(rows.filter((r) => r.date === today)), from, balance, low: Boolean(balance && balance.usd < settings.lowAt),
      note: s?.note || (on ? "" : p.note || ""), error: s?.error || "", at: s?.at || 0, never: Boolean(s && !s.at) };
  });
  const apps = {}; for (const r of reports) if (r.app && r.date.startsWith(month)) apps[r.app] = round((apps[r.app] || 0) + r.usd);
  const total = round(list.reduce((a, p) => a + p.month, 0)), dom = Number(today.slice(8)), len = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  return { now, today, month, total, lastMonth: round(list.reduce((a, p) => a + p.lastMonth, 0)), pace: dom >= 3 && dom < len - 1 ? round((total / dom) * len) : null, list, days: Object.entries(days).map(([date, by]) => ({ date, by })),
    models: Object.entries(models).map(([k, usd]) => { const i = k.indexOf("|"); return { provider: k.slice(0, i), model: k.slice(i + 1), usd }; }).sort((a, b) => b.usd - a.usd).slice(0, 40), apps: Object.entries(apps).map(([app, usd]) => ({ app, usd })).sort((a, b) => b.usd - a.usd),
    buys: data.buys.slice(-20).reverse(), buying: settings.buying, maxOnce: settings.maxOnce, maxDay: settings.maxDay, demo: settings.demo };
}
/** "I have $X there right now", for the companies that won't say. */
export function typeBalance({ env, store, id, usd, now = Date.now(), settings }) {
  const p = summary({ env, store, now, settings }).list.find((x) => x.id === id), n = Number(usd);
  if (!p) throw new Error("No such company"); if (usd === null) delete store.data.typed[id];
  else { if (!Number.isFinite(n) || n < 0 || n > 1e6) throw new Error("Type an amount in dollars"); store.data.typed[id] = { usd: round(n), date: iso(now), spentThatDay: p.today }; }
  store.save();
}
