// What the tab remembers, in one small file: the last numbers read, month totals as they grow (for companies that only
// give a month), balances you typed in, calls your own apps reported, and every purchase made from here.
import fs from "node:fs"; import path from "node:path";

const EMPTY = () => ({ v: 1, seen: {}, totals: {}, typed: {}, reports: {}, buys: [], custom: [], hidden: {} });
export function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const file = path.join(dir, "tab.json"); let data = EMPTY();
  if (fs.existsSync(file)) {
    // A file that can't be read stops the start-up: beginning again from nothing would forget the day's purchases.
    try { data = { ...EMPTY(), ...JSON.parse(fs.readFileSync(file, "utf8")) }; } catch { throw new Error(`${file} is damaged. Move it somewhere else to start fresh.`); }
  }
  const save = () => { const tmp = `${file}.tmp`; fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 }); fs.renameSync(tmp, file); };
  // For small things that arrive in bursts: at once if it has been quiet, otherwise once a second. Purchases never wait.
  let last = 0, timer = null; const now = () => { clearTimeout(timer); timer = null; last = Date.now(); save(); };
  const saveSoon = () => { if (timer) return; const wait = last + 1000 - Date.now(); if (wait <= 0) return now(); timer = setTimeout(now, wait); };
  process.once("exit", () => { if (timer) now(); });
  return { data, save, saveSoon };
}

/** Month totals -> days, from how much the total moved since the last look. A first look belongs to no day we know. */
export function noteTotals(data, id, monthTotals, today) {
  const t = (data.totals[id] ||= { last: {}, days: {} });
  for (const [m, usd] of Object.entries(monthTotals)) {
    const before = t.last[m];
    // A month that started since we began watching starts from zero.
    const grew = before != null ? usd - before : Object.keys(t.last).length && m === today.slice(0, 7) ? usd : 0;
    if (grew > 0) { const d = m === today.slice(0, 7) ? today : `${m}-${String(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate())}`; t.days[d] = round((t.days[d] || 0) + grew); }
    t.last[m] = usd;
  }
  return Object.entries(t.days).map(([date, usd]) => ({ date, usd, model: "" }));
}

export const round = (n) => Math.round(n * 1e6) / 1e6;
const MAX_REPORT_ROWS = 20000, MAX_NEW_A_DAY = 1000;
/** One call (or a batch) your own app made. Kept as a total per day, company, model and app: no text is ever stored. */
export function addReport(data, r, today) {
  const clean = (v, n) => String(v || "").replace(/[^\w .:/@+-]/g, "").slice(0, n), usd = Number(r.usd);
  if (!Number.isFinite(usd) || usd < 0 || usd > 10000) throw new Error("usd must be a number from 0 to 10000");
  const k = [today, clean(r.provider, 40), clean(r.model, 80), clean(r.app, 40)].join("|"); if (!clean(r.provider, 40)) throw new Error("provider is missing");
  if (!Object.hasOwn(data.reports, k) && Object.keys(data.reports).filter((x) => x.startsWith(`${today}|`)).length >= MAX_NEW_A_DAY) throw new Error("Too many different models and apps in one day");
  if (!Object.hasOwn(data.reports, k) && Object.keys(data.reports).length >= MAX_REPORT_ROWS) { const old = Object.keys(data.reports).sort()[0]; delete data.reports[old]; }
  data.reports[k] = round((Object.hasOwn(data.reports, k) ? data.reports[k] : 0) + usd);
}
export const reportRows = (data) => Object.entries(data.reports).map(([k, usd]) => { const [date, given, model, app] = k.split("|");
  // An app that couldn't name the company says "other". A SubQ model is SubQ's bill whatever it was filed under.
  const provider = given === "other" && /^subq/i.test(model || "") ? "subq" : given; return { date, provider, model, app, usd }; });
