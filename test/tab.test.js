// Everything here runs against pretend companies: no key, no network, no money.
import test from "node:test"; import assert from "node:assert/strict"; import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { makeApp } from "../server.js"; import { noteTotals, addReport } from "../lib/store.js";

const NOW = Date.parse("2026-12-20T15:00:00Z"), PW = "a long enough password";
const KEYS = { ANTHROPIC_ADMIN_KEY: "sk-ant-admin-SECRET1", OPENAI_ADMIN_KEY: "sk-admin-SECRET2", XAI_MANAGEMENT_KEY: "xai-SECRET3", XAI_TEAM_ID: "team-1", DEEPINFRA_API_KEY: "di-SECRET4", OPENROUTER_MANAGEMENT_KEY: "sk-or-SECRET5" };
const J = (o, status = 200) => new Response(JSON.stringify(o), { status });
function world(over = {}) {
  const seen = []; let di = 1234;
  const f = async (url, o = {}) => {
    seen.push({ url, method: o.method, body: o.body && JSON.parse(o.body), headers: o.headers, redirect: o.redirect }); const u = new URL(url), k = u.hostname + u.pathname; if (over[k]) return over[k](u, o);
    if (k === "api.anthropic.com/v1/organizations/cost_report") return u.searchParams.get("page") ? J({ data: [{ starting_at: "2026-12-20T00:00:00Z", results: [{ amount: "250", model: "claude-x" }] }], has_more: false }) : J({ data: [{ starting_at: "2026-12-01T00:00:00Z", results: [{ amount: "123.45", model: "claude-x" }, { amount: "100", model: null, description: "Web search" }] }, { starting_at: "2026-11-15T00:00:00Z", results: [{ amount: "500", model: "claude-x" }] }], has_more: true, next_page: "p2" });
    if (k === "api.openai.com/v1/organization/costs") return J({ data: [{ start_time: Date.parse("2026-12-20T00:00:00Z") / 1000, results: [{ amount: { value: 0.054, currency: "usd" }, line_item: "gpt-x, input" }] }], has_more: false });
    if (k.endsWith("/teams/team-1/usage")) return J({ timeSeries: [{ group: ["Chat grok-x"], dataPoints: [{ timestamp: "2026-12-19T00:00:00Z", values: [1.5] }, { timestamp: "2026-12-20T00:00:00Z", values: [0] }] }] });
    if (k.endsWith("/postpaid/invoice/preview")) return J({ coreInvoice: { prepaidCredits: { val: "-4500" }, prepaidCreditsUsed: { val: "150" } } });
    if (k.endsWith("/prepaid/top-up")) return J({ change: { topupStatus: "TO_CHARGE" } });
    if (k === "api.deepinfra.com/payment/usage") return J({ initial_month: "2026.11", months: [{ period: "2026.11", total_cost: 900, items: [] }, { period: "2026.12", total_cost: di, items: [{ model: { model_name: "maker/model-y" }, cost: di }] }] });
    if (k === "api.deepinfra.com/payment/checklist") return J({ stripe_balance: -20, recent: 1.5, suspended: false });
    if (k === "api.deepinfra.com/payment/funds") return J({ checkout_url: null });
    if (k === "openrouter.ai/api/v1/credits") return J({ data: { total_credits: 10, total_usage: 7.5 } });
    if (k === "openrouter.ai/api/v1/activity") return J({ data: [{ date: "2026-12-19", model: "a/b", usage: 0.25 }] });
    throw new Error("unexpected " + url);
  };
  return { f, seen, grow: (n) => { di += n; } };
}
async function start(env = {}, over) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tab-")), w = world(over), t = { now: NOW }, e = { DATA_DIR: dir, TAB_PASSWORD: PW, ...KEYS, ...env }, s = http.createServer(makeApp({ env: e, fetchImpl: w.f, clock: () => t.now })); await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${s.address().port}`; let cookie = ""; const go = async (p, body, h = {}) => { const r = await fetch(base + p, { method: body ? "POST" : "GET", headers: { ...(body ? { "Content-Type": "application/json", "X-Tab": "1" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...h }, body: body && JSON.stringify(body) }); const c = r.headers.get("set-cookie"); if (c) cookie = c.split(";")[0]; const text = await r.text(); let d; try { d = JSON.parse(text); } catch { d = text; } return { status: r.status, d, text, r }; };
  return { go, w, t, dir, base, in: () => go("/api/sign-in", { password: PW }), clear: () => { cookie = ""; }, stop: () => s.close() };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test("adds up every company in dollars", async (T) => {
  const a = await start(); T.after(a.stop); await a.in(); const { d, text } = await a.go("/api/tab"), by = Object.fromEntries(d.list.map((p) => [p.id, p]));
  near(by.claude.month, 4.7345); near(by.claude.lastMonth, 5); near(by.claude.today, 2.5); near(by.chatgpt.month, 0.054); near(by.grok.month, 1.5); near(by.deepinfra.month, 12.34); near(by.deepinfra.lastMonth, 9); near(by.openrouter.month, 0.25);
  near(by.grok.balance.usd, 43.5); near(by.deepinfra.balance.usd, 18.5); near(by.openrouter.balance.usd, 2.5); assert.equal(by.openrouter.low, true); assert.equal(by.claude.balance, null);
  near(d.total, 4.7345 + 0.054 + 1.5 + 12.34 + 0.25); assert.ok(d.models.some((m) => m.model === "maker/model-y")); assert.ok(!/SECRET/.test(text), "no key reaches the page");
  assert.ok(a.w.seen.every((c) => c.redirect === "error")); assert.ok(!/SECRET/.test(fs.readFileSync(path.join(a.dir, "tab.json"), "utf8")), "no key is written down");
});
test("month totals turn into days", () => {
  const data = { totals: {} }; assert.deepEqual(noteTotals(data, "x", { "2026-12": 5 }, "2026-12-30"), []); noteTotals(data, "x", { "2026-12": 6 }, "2026-12-30"); noteTotals(data, "x", { "2026-12": 6.5, "2027-01": 0.4 }, "2027-01-01");
  assert.deepEqual(noteTotals(data, "x", { "2026-12": 6.5, "2027-01": 0.4 }, "2027-01-01").map((d) => [d.date, d.usd]), [["2026-12-30", 1], ["2026-12-31", 0.5], ["2027-01-01", 0.4]]);
});
test("one company failing keeps its last numbers and hides the key", async (T) => {
  let bad = false; const a = await start({}, { "api.openai.com/v1/organization/costs": () => bad ? J({ error: { message: "Incorrect API key sk-admin-SECRET2" } }, 401) : J({ data: [{ start_time: NOW / 1000, results: [{ amount: { value: 2 } }] }] }) }); T.after(a.stop); await a.in(); await a.go("/api/tab"); bad = true; a.t.now += 11 * 60_000;
  const { d, text } = await a.go("/api/tab"), p = d.list.find((x) => x.id === "chatgpt"); near(p.month, 2); assert.match(p.error, /refused the key/); assert.ok(!/SECRET/.test(text));
});
test("nothing shows without the password, and guessing is stopped", async (T) => {
  const a = await start(); T.after(a.stop); for (const p of ["/api/tab"]) assert.equal((await a.go(p)).status, 401); for (const p of ["/api/refresh", "/api/balance", "/api/buy/quote", "/api/buy/confirm"]) assert.equal((await a.go(p, {})).status, 401); assert.equal(a.w.seen.length, 0);
  for (let i = 0; i < 8; i++) assert.equal((await a.go("/api/sign-in", { password: "nope" })).status, 401); assert.equal((await a.in()).status, 429); a.t.now += 16 * 60_000; assert.equal((await a.in()).status, 200);
  const good = (await a.in()).r.headers.get("set-cookie"); assert.match(good, /HttpOnly/); assert.match(good, /SameSite=Strict/); a.clear();
  assert.equal((await a.go("/api/tab", null, { Cookie: `tab=${a.t.now + 9e9}.${"A".repeat(43)}` })).status, 401); assert.equal((await a.go("/api/tab", null, { Cookie: good.split(";")[0] })).status, 200); a.t.now += 31 * 864e5; assert.equal((await a.go("/api/tab", null, { Cookie: good.split(";")[0] })).status, 401);
});
test("another site can't press the buttons, and with no password only this computer can look", async (T) => {
  const a = await start(); T.after(a.stop); await a.in(); assert.equal((await a.go("/api/refresh", {}, { "X-Tab": "" })).status, 403);
  const b = await start({ TAB_PASSWORD: "" }); T.after(b.stop); assert.equal((await b.go("/api/tab")).status, 200);
  const r = await new Promise((ok) => http.get({ host: "127.0.0.1", port: new URL(b.base).port, path: "/api/tab", headers: { Host: "evil.example" } }, (x) => ok(x.statusCode))); assert.equal(r, 403);
  assert.throws(() => makeApp({ env: { DATA_DIR: a.dir, ALLOW_BUYING: "true" } }), /needs a password/); assert.throws(() => makeApp({ env: { DATA_DIR: a.dir, TAB_PASSWORD: "short" } }), /12/);
});
const BUY = { ALLOW_BUYING: "true", BUY_MAX_ONCE: "25", BUY_MAX_DAY: "40" }, bought = (a) => a.w.seen.filter((c) => /top-up|\/funds/.test(c.url));
test("buying is off until it's turned on", async (T) => { const a = await start(); T.after(a.stop); await a.in(); assert.match((await a.go("/api/buy/quote", { id: "grok", cents: 500 })).d.error, /turned off/); assert.ok(!(await a.go("/api/tab")).d.list.some((p) => p.buyHere)); });
test("a purchase needs a quote, then the password, and happens once", async (T) => {
  const a = await start(BUY); T.after(a.stop); await a.in(); let q = (await a.go("/api/buy/quote", { id: "grok", cents: 1000 })).d; assert.equal(bought(a).length, 0);
  assert.equal((await a.go("/api/buy/confirm", { ticket: q.ticket, password: "wrong" })).status, 401); assert.equal(bought(a).length, 0);
  const two = await Promise.all([1, 2].map(() => a.go("/api/buy/confirm", { ticket: q.ticket, password: PW }))); assert.deepEqual(two.map((x) => x.status).sort(), [200, 400]); assert.equal(bought(a).length, 1); assert.deepEqual(bought(a)[0].body, { amount: { val: "1000" } }); assert.equal(two.find((x) => x.status === 200).d.status, "charging");
  q = (await a.go("/api/buy/quote", { id: "deepinfra", cents: 2000 })).d; await a.go("/api/buy/confirm", { ticket: q.ticket, password: PW }); assert.deepEqual(bought(a)[1].body, { amount: 2000 });
  assert.match((await a.go("/api/buy/quote", { id: "grok", cents: 1100 })).d.error, /24 hours/); assert.match((await a.go("/api/buy/quote", { id: "grok", cents: 2600 })).d.error, /at a time/); for (const c of [0, -500, 10.5, "500", null]) assert.equal((await a.go("/api/buy/quote", { id: "grok", cents: c })).status, 400); assert.equal((await a.go("/api/buy/quote", { id: "claude", cents: 500 })).status, 400);
  q = (await a.go("/api/buy/quote", { id: "grok", cents: 500 })).d; a.t.now += 3 * 60_000; assert.match((await a.go("/api/buy/confirm", { ticket: q.ticket, password: PW })).d.error, /Nothing was bought/); assert.equal(bought(a).length, 2);
});
test("no clear answer is never tried again and counts as spent", async (T) => {
  const a = await start(BUY, { "management-api.x.ai/v1/billing/teams/team-1/prepaid/top-up": () => { throw new Error("socket hang up"); } }); T.after(a.stop); await a.in(); const q = (await a.go("/api/buy/quote", { id: "grok", cents: 2500 })).d, r = await a.go("/api/buy/confirm", { ticket: q.ticket, password: PW }); assert.equal(r.d.status, "unsure"); assert.equal(bought(a).length, 1); assert.match((await a.go("/api/buy/quote", { id: "deepinfra", cents: 2000 })).d.error, /24 hours/);
});
test("a refused card doesn't count, and only Stripe's payment page is offered", async (T) => {
  let link = "https://evil.example/pay"; const a = await start(BUY, { "management-api.x.ai/v1/billing/teams/team-1/prepaid/top-up": () => J({ message: "card declined" }, 402), "api.deepinfra.com/payment/funds": () => J({ checkout_url: link }) }); T.after(a.stop); await a.in();
  const buy = async (id) => { const q = (await a.go("/api/buy/quote", { id, cents: 2000 })).d; return (await a.go("/api/buy/confirm", { ticket: q.ticket, password: PW })).d; }; let r = await buy("grok"); assert.equal(r.status, "failed"); assert.match(r.why, /card declined/); r = await buy("deepinfra"); assert.equal(r.status, "unsure"); assert.ok(!r.url); link = "https://checkout.stripe.com/c/pay/1"; r = await buy("deepinfra"); assert.equal(r.status, "checkout"); assert.equal(r.url, link);
});
test("a typed balance counts down", async (T) => {
  const a = await start({}, { "api.openai.com/v1/organization/costs": () => J({ data: [{ start_time: NOW / 1000, results: [{ amount: { value: a.spent } }] }] }) }); a.spent = 2; T.after(a.stop); await a.in(); await a.go("/api/tab"); assert.equal((await a.go("/api/balance", { id: "chatgpt", usd: 10 })).status, 200); const left = async () => (await a.go("/api/tab")).d.list.find((p) => p.id === "chatgpt").balance; near((await left()).usd, 10); a.spent = 5; a.t.now += 11 * 60_000; near((await left()).usd, 7); assert.equal((await left()).exact, false); assert.equal((await a.go("/api/balance", { id: "chatgpt", usd: "x" })).status, 400);
});
test("your apps can report, and only fill in where a company doesn't", async (T) => {
  const tok = "r".repeat(24), a = await start({ REPORT_TOKEN: tok }); T.after(a.stop); const H = { Authorization: `Bearer ${tok}` }, say = (b, h = H) => a.go("/api/report", b, h);
  assert.equal((await say({ provider: "gemini", model: "flash", app: "site", usd: 0.5 }, {})).status, 401); assert.equal((await say({ provider: "gemini", model: "flash", app: "site", usd: 0.5 })).status, 200); await say({ provider: "gemini", model: "flash", app: "site", usd: 0.25 }); await say({ provider: "claude", app: "site", usd: 100 }); assert.equal((await say({ provider: "gemini", usd: -1 })).status, 400); assert.equal((await a.go("/api/tab", null, H)).status, 401);
  await a.in(); const { d } = await a.go("/api/tab"); near(d.list.find((p) => p.id === "gemini").month, 0.75); near(d.list.find((p) => p.id === "claude").month, 4.7345); near(d.apps[0].usd, 100.75); const data = { reports: {} }; addReport(data, { provider: "__proto__", usd: 1 }, "2026-12-20"); assert.equal({}.x, undefined);
});
test("the page is locked down, and the demo needs no key", async (T) => {
  const a = await start(); T.after(a.stop); const p = await a.go("/"); assert.match(p.r.headers.get("content-security-policy"), /default-src 'none'/); assert.equal((await a.go("/../server.js")).status, 404); assert.equal((await a.go("/lib/providers.js")).status, 404); assert.equal((await a.go("/.env")).status, 404);
  const b = await start({ DEMO: "true", TAB_PASSWORD: "", ALLOW_BUYING: "true" }); T.after(b.stop); const d = (await b.go("/api/tab")).d; assert.ok(d.demo && d.total > 0 && !d.buying); assert.equal(b.w.seen.length, 0); assert.equal((await b.go("/api/buy/quote", { id: "grok", cents: 500 })).status, 400);
});

test("signing out ends the pass itself, even after a restart, and leaves other browsers signed in", async () => {
  const { makeAuth } = await import("../lib/auth.js"), out = {}, a = makeAuth(PW, out), one = a.pass(1000).value, two = a.pass(1000).value;
  assert.ok(a.ok(one, 2000)); assert.ok(a.end(one, 2000)); assert.ok(!a.ok(one, 2000)); assert.ok(a.ok(two, 2000)); assert.ok(!makeAuth(PW, JSON.parse(JSON.stringify(out))).ok(one, 2000));
  assert.ok(!makeAuth("another-password-1").ok(two, 2000)); assert.ok(!a.ok(two.replace(/^\d/, "9"), 2000)); a.end(two, 1000 + 31 * 864e5); assert.deepEqual(out, {}, "old ones are cleared out");
});
test("a crowd guessing can't lock the owner out or wipe the count", async () => {
  const { makeAuth } = await import("../lib/auth.js"), a = makeAuth(PW);
  await Promise.all(Array.from({ length: 60 }, (_, i) => a.check("nope", `10.0.0.${i}`, 1000))); assert.equal(await a.check(PW, "home", 1000), true); assert.equal(await a.check("nope", "bad", 1000), false); assert.equal(await a.check("nope", "bad", 1000), false); assert.equal(await a.check(PW, "bad", 1000), "wait");
  for (let i = 0; i < 9; i++) await a.check("nope", `2001:db8:1:2::${i + 1}`, 1000); assert.equal(await a.check(PW, "2001:db8:1:2::ff", 1000), "wait", "one block of long addresses is one place");
});
test("guesses sent all at once still stop at eight, and reports in a burst are all kept", async () => {
  const { makeAuth } = await import("../lib/auth.js"), a = makeAuth(PW), r = await Promise.all(Array.from({ length: 30 }, () => a.check("nope", "x", 1000))); assert.equal(r.filter((v) => v === false).length, 8); assert.equal(r.filter((v) => v === "wait").length, 22);
  const { openStore } = await import("../lib/store.js"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "tab-")), s = openStore(dir), n = () => JSON.parse(fs.readFileSync(path.join(dir, "tab.json"), "utf8")).typed.n;
  for (let i = 1; i <= 50; i++) { s.data.typed.n = i; s.saveSoon(); } assert.equal(n(), 1); await new Promise((ok) => setTimeout(ok, 1100)); assert.equal(n(), 50);
});
test("a copied sign-in stops working after sign-out", async (T) => {
  const a = await start(); T.after(a.stop); const r = await fetch(`${a.base}/api/sign-in`, { method: "POST", headers: { "X-Tab": "1" }, body: JSON.stringify({ password: PW }) }), c = r.headers.get("set-cookie").split(";")[0], see = () => fetch(`${a.base}/api/tab`, { headers: { Cookie: c } }).then((x) => x.status);
  assert.equal(await see(), 200); await fetch(`${a.base}/api/sign-out`, { method: "POST", headers: { "X-Tab": "1", Cookie: c }, body: "{}" }); assert.equal(await see(), 401);
});
test("with no password it answers only this computer, whatever name the visitor gives", async () => {
  const { makeApp } = await import("../server.js"), app = makeApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "tab-")) } });
  const ask = (host, remoteAddress) => new Promise((ok) => app({ url: "/", method: "GET", headers: { host }, socket: { remoteAddress } }, { writeHead(code) { ok(code); }, end() {} }));
  assert.equal(await ask("localhost:8787", "127.0.0.1"), 200); assert.equal(await ask("localhost:8787", "::ffff:127.0.0.1"), 200); assert.equal(await ask("localhost:8787", "203.0.113.9"), 403); assert.equal(await ask("evil.example", "127.0.0.1"), 403);
});
test("one bad app can't push out older reports", async () => {
  const { addReport } = await import("../lib/store.js"), d = { reports: { "2026-01-01|gemini|m|a": 1 } };
  for (let i = 0; i < 1000; i++) addReport(d, { provider: `p${i}`, usd: 1 }, "2026-02-01"); assert.throws(() => addReport(d, { provider: "more", usd: 1 }, "2026-02-01"), /Too many/); addReport(d, { provider: "p1", usd: 1 }, "2026-02-01"); assert.equal(d.reports["2026-01-01|gemini|m|a"], 1);
});

test("a password with an emoji works even when it arrives in pieces", async (T) => {
  const a = await start({ TAB_PASSWORD: "bike shop key 🔑" }); T.after(a.stop); const body = Buffer.from(JSON.stringify({ password: "bike shop key 🔑" })), cut = body.indexOf(0xf0) + 2, u = new URL(a.base);
  const code = await new Promise((ok, no) => { const r = http.request({ host: u.hostname, port: u.port, path: "/api/sign-in", method: "POST", headers: { "X-Tab": "1", "Content-Length": body.length } }, (x) => { x.resume(); ok(x.statusCode); }); r.on("error", no); r.write(body.subarray(0, cut)); setTimeout(() => r.end(body.subarray(cut)), 60); }); assert.equal(code, 200);
});
test("companies can be hidden, shown, added and removed, and spending can't be hidden", async (T) => {
  const tok = "r".repeat(24), a = await start({ REPORT_TOKEN: tok }); T.after(a.stop); await a.in();
  const tab = async () => (await a.go("/api/tab")).d, co = async (b) => { const r = await a.go("/api/company", b); return { status: r.status, ...r.d }; }, find = async (id) => (await tab()).list.find((p) => p.id === id);
  assert.ok(await find("subq"), "SubQ is on the tab");
  assert.equal((await co({ action: "hide", id: "meta" })).ok, true); assert.equal((await find("meta")).hidden, true);
  assert.equal((await co({ action: "show", id: "meta" })).ok, true); assert.equal((await find("meta")).hidden, false);
  // Hidden, then it costs something: it shows again, and the total counts it.
  await co({ action: "hide", id: "subq" }); const before = (await tab()).total;
  await a.go("/api/report", { provider: "subq", model: "savant", app: "pushback", usd: 0.5 }, { Authorization: `Bearer ${tok}` });
  const s = await find("subq"); assert.equal(s.hidden, false); assert.equal(s.month, 0.5); assert.equal(Math.round(((await tab()).total - before) * 100), 50);
  // One of your own.
  assert.equal((await co({ action: "add", name: "My Host", buyUrl: "https://example.com/billing" })).ok, true);
  const mine = await find("my-host"); assert.equal(mine.name, "My Host"); assert.equal(mine.added, true); assert.equal(mine.buyUrl, "https://example.com/billing");
  assert.equal((await co({ action: "add", name: "My Host" })).status, 400, "no doubles"); assert.equal((await co({ action: "add", name: "Claude" })).status, 400);
  assert.equal((await co({ action: "add", name: "Bad", buyUrl: "javascript:alert(1)" })).status, 400); assert.equal((await co({ action: "add", name: "<>" })).status, 400);
  assert.equal((await a.go("/api/balance", { id: "my-host", usd: 12 })).d.ok, true); assert.equal((await find("my-host")).balance.usd, 12);
  assert.equal((await co({ action: "remove", id: "my-host" })).ok, true); assert.equal(await find("my-host"), undefined);
  assert.equal((await co({ action: "remove", id: "claude" })).status, 400); assert.equal((await co({ action: "hide", id: "nope" })).status, 400);
  // A name your apps report under that nobody added shows up by itself.
  await a.go("/api/report", { provider: "newco", model: "m", app: "x", usd: 0.1 }, { Authorization: `Bearer ${tok}` }); assert.equal((await find("newco")).month, 0.1);
  // It survives a restart.
  await co({ action: "hide", id: "openrouter" }); const saved = JSON.parse(fs.readFileSync(path.join(a.dir, "tab.json"), "utf8")); assert.equal(saved.hidden.openrouter, true);
  a.clear(); assert.equal((await a.go("/api/company", { action: "hide", id: "meta" })).status, 401, "signed out can't change it");
});
test("Meta bills after the fact, so it has no balance to set", async (T) => {
  const a = await start({}); T.after(a.stop); await a.in();
  const meta = (await a.go("/api/tab")).d.list.find((p) => p.id === "meta"); assert.equal(meta.billedAfter, true); assert.equal(meta.balance, null);
  const r = await a.go("/api/balance", { id: "meta", usd: 20 }); assert.equal(r.status, 400); assert.match(r.d.error, /bills you after/);
  assert.equal((await a.go("/api/balance", { id: "subq", usd: 20 })).d.ok, true);
});
test("other AIs can be picked from a ready list, and a SubQ report filed under 'other' counts as SubQ", async (T) => {
  const tok = "r".repeat(24), a = await start({ REPORT_TOKEN: tok }); T.after(a.stop); await a.in();
  const tab = async () => (await a.go("/api/tab")).d;
  let t = await tab(); assert.ok(t.more.some((m) => m.id === "together" && m.kind === "open")); assert.ok(!t.more.some((m) => m.id === "subq"));
  assert.equal((await a.go("/api/company", { action: "add", pick: "together" })).d.ok, true);
  t = await tab(); const tg = t.list.find((p) => p.id === "together"); assert.equal(tg.name, "Together AI"); assert.ok(tg.buyUrl.startsWith("https://")); assert.ok(!t.more.some((m) => m.id === "together"));
  assert.equal((await a.go("/api/company", { action: "add", pick: "together" })).status, 400); assert.equal((await a.go("/api/company", { action: "add", pick: "nope" })).status, 400);
  await a.go("/api/report", { provider: "together", model: "llama", app: "pushback", usd: 0.2 }, { Authorization: `Bearer ${tok}` }); assert.equal((await tab()).list.find((p) => p.id === "together").month, 0.2);
  await a.go("/api/report", { provider: "other", model: "subq-savant-1.5", app: "pushback", usd: 0.3 }, { Authorization: `Bearer ${tok}` });
  t = await tab(); assert.equal(t.list.find((p) => p.id === "subq").month, 0.3); assert.equal(t.list.find((p) => p.id === "other"), undefined);
  await a.go("/api/report", { provider: "other", model: "mystery", app: "pushback", usd: 0.1 }, { Authorization: `Bearer ${tok}` }); assert.equal((await tab()).list.find((p) => p.id === "other").name, "Other");
  await a.go("/api/report", { provider: "groq", model: "x", app: "pushback", usd: 0.1 }, { Authorization: `Bearer ${tok}` }); assert.equal((await tab()).list.find((p) => p.id === "groq").name, "Groq", "a listed company your apps report under shows by its real name");
});
