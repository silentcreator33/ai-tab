// AI Tab: what you owe the AI companies, on one page. No packages to install: this is all of it.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { openStore, addReport } from "./lib/store.js"; import { refresh, summary, typeBalance, addCompany, removeCompany, setHidden } from "./lib/tab.js"; import { makeBuying } from "./lib/buying.js"; import { makeAuth } from "./lib/auth.js"; import { DEMO_ENV, fillDemo } from "./lib/demo.js"; import crypto from "node:crypto";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILES = { "/": ["index.html", "text/html"], "/app.js": ["app.js", "text/javascript"], "/style.css": ["style.css", "text/css"], "/icon.svg": ["icon.svg", "image/svg+xml"],
  // What lets a phone or computer install the page as an app: its name, colours and icons. Nothing else changes.
  "/app.webmanifest": ["app.webmanifest", "application/manifest+json"], "/icon-192.png": ["icon-192.png", "image/png"], "/icon-512.png": ["icon-512.png", "image/png"], "/icon-180.png": ["icon-180.png", "image/png"] };
const SAFE = { "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store", "Cross-Origin-Opener-Policy": "same-origin" };
const money = (v, d) => { const n = Number(v || d); if (!Number.isFinite(n) || n < 0) throw new Error("A dollar setting isn't a number."); return n; };

export function makeApp({ env = process.env, fetchImpl = fetch, clock = Date.now } = {}) {
  const demo = env.DEMO === "true", keys = demo ? DEMO_ENV : env;
  const settings = { demo, buying: env.ALLOW_BUYING === "true" && Boolean(env.TAB_PASSWORD) && !demo, maxOnce: money(env.BUY_MAX_ONCE, 25), maxDay: money(env.BUY_MAX_DAY, 50), lowAt: money(env.LOW_AT, 5) };
  if (env.ALLOW_BUYING === "true" && !env.TAB_PASSWORD && !demo) throw new Error("Buying needs a password. Set TAB_PASSWORD too.");
  const store = demo ? { data: { v: 1, seen: {}, totals: {}, typed: {}, reports: {}, buys: [], custom: [], hidden: {} }, save() {}, saveSoon() {} } : openStore(env.DATA_DIR || path.join(HERE, "data")); if (demo) fillDemo(store.data, clock());
  const auth = makeAuth(env.TAB_PASSWORD || "", (store.data.signedOut ||= {}));
  const buying = makeBuying({ env: keys, store, settings, fetchImpl }), logToken = (env.REPORT_TOKEN || "").trim(); if (logToken && logToken.length < 20) throw new Error("REPORT_TOKEN needs at least 20 characters.");
  let looked = 0, looking = null;
  const look = (force) => { if (demo || (!force && clock() - looked < 10 * 60_000) || (force && clock() - looked < 15_000)) return looking || Promise.resolve(); return (looking ||= refresh({ env: keys, store, now: clock(), fetchImpl }).finally(() => { looked = clock(); looking = null; })); };
  const send = (res, code, body, more = {}) => { const b = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)); res.writeHead(code, { ...SAFE, "Content-Type": "application/json; charset=utf-8", "Content-Length": b.length, ...more }); res.end(b); };
  const read = (req) => new Promise((ok, no) => { const got = []; let n = 0; req.on("data", (c) => { n += c.length; if (n > 20_000) { no(new Error("Too long")); req.destroy(); } else got.push(c); }); req.on("end", () => { try { const v = JSON.parse(Buffer.concat(got).toString() || "{}"); /* joined first: a letter like é can arrive in two halves */ if (!v || typeof v !== "object") throw 0; ok(v); } catch { no(new Error("That wasn't readable.")); } }); req.on("error", no); });
  // Behind a host like Cloud Run the last address in the list is the one it saw itself; the ones before it can be made up.
  const from = (req) => (env.BEHIND_PROXY === "true" && String(req.headers["x-forwarded-for"] || "").split(",").pop().trim()) || req.socket.remoteAddress || "?";
  // Both have to be this computer: the name can be made up by anyone, and the address alone would let a web page elsewhere point its own name here.
  const local = (req) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || "") && /^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/.test(req.socket.remoteAddress || "");

  return async (req, res) => {
    try {
      const url = new URL(req.url, "http://x"), p = url.pathname, post = req.method === "POST";
      // With no password only this computer may look, under its own name: a web page elsewhere can't point its address here.
      if (!auth.on && !demo && !local(req)) return send(res, 403, { error: "Set TAB_PASSWORD to open this from anywhere but this computer." });
      if (req.method === "GET" && FILES[p]) { const [f, type] = FILES[p]; return send(res, 200, fs.readFileSync(path.join(HERE, "public", f)), { "Content-Type": type.startsWith("image/png") ? type : `${type}; charset=utf-8` }); }
      if (!p.startsWith("/api/")) return send(res, 404, { error: "Not found" });

      // Your own apps report here, with their own token. It can add to the tab and do nothing else.
      if (p === "/api/report" && post) {
        const given = String(req.headers.authorization || "").replace(/^Bearer /, ""), h = (s) => crypto.createHash("sha256").update(s).digest();
        if (!logToken) return send(res, 401, { error: "Reports are off. Set REPORT_TOKEN on the server first." });
        if (!crypto.timingSafeEqual(h(given), h(logToken))) return send(res, 401, { error: "Wrong or missing report token" });
        const b = await read(req); try { addReport(store.data, b, new Date(clock()).toISOString().slice(0, 10)); } catch (e) { return send(res, 400, { error: e.message }); } store.saveSoon(); return send(res, 200, { ok: true });
      }
      // Everything else that changes something must come from this page: other sites can't set this header.
      if (post && req.headers["x-tab"] !== "1") return send(res, 403, { error: "Not from this page" });
      const cookie = Object.fromEntries(String(req.headers.cookie || "").split(/;\s*/).map((c) => { const i = c.indexOf("="); return [c.slice(0, i), c.slice(i + 1)]; })), signedIn = demo || !auth.on || auth.ok(cookie.tab, clock());
      const https = env.BEHIND_PROXY === "true" || req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
      if (p === "/api/sign-in" && post) {
        const b = await read(req), r = await auth.check(b.password, from(req), clock()); if (r === "wait") return send(res, 429, { error: "Too many wrong tries. Wait 15 minutes." }); if (!r) return send(res, 401, { error: "That's not the password." });
        const c = auth.pass(clock()); return send(res, 200, { ok: true }, { "Set-Cookie": `tab=${c.value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${c.seconds}${https}` });
      }
      if (!signedIn) return send(res, 401, { error: "Sign in", signIn: true });
      if (p === "/api/sign-out" && post) { if (auth.end(cookie.tab, clock())) store.save(); return send(res, 200, { ok: true }, { "Set-Cookie": `tab=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${https}` }); }
      if (p === "/api/tab" && req.method === "GET") { await look(false); return send(res, 200, { ...summary({ env: keys, store, now: clock(), settings }), signedIn: auth.on && !demo }); }
      if (p === "/api/refresh" && post) { await look(true); return send(res, 200, { ok: true }); }
      if (p === "/api/balance" && post) { if (demo) return send(res, 400, { error: "This is the demo, so nothing is saved." }); const b = await read(req); try { typeBalance({ env: keys, store, id: b.id, usd: b.usd, now: clock(), settings }); } catch (e) { return send(res, 400, { error: e.message }); } return send(res, 200, { ok: true }); }
      if (p === "/api/company" && post) {
        if (demo) return send(res, 400, { error: "This is the demo, so nothing is saved." }); const b = await read(req);
        try { if (b.action === "add") addCompany({ store, name: b.name, buyUrl: b.buyUrl, pick: b.pick }); else if (b.action === "remove") removeCompany({ store, id: String(b.id || "") }); else if (b.action === "hide" || b.action === "show") setHidden({ store, id: String(b.id || ""), hidden: b.action === "hide" }); else throw new Error("Not something the tab can do"); } catch (e) { return send(res, 400, { error: e.message }); }
        return send(res, 200, { ok: true });
      }
      if (p === "/api/buy/quote" && post) { const b = await read(req); try { return send(res, 200, buying.quote(b.id, b.cents, clock())); } catch (e) { return send(res, 400, { error: e.message }); } }
      if (p === "/api/buy/confirm" && post) {
        const b = await read(req), r = await auth.check(b.password, `browser ${auth.who(cookie.tab, clock())}`, clock()); if (r === "wait") return send(res, 429, { error: "Too many wrong tries. Nothing was bought. Wait 15 minutes." }); if (!r) return send(res, 401, { error: "That's not the password. Nothing was bought." });
        try { const out = await buying.confirm(b.ticket, clock()); looked = 0; return send(res, 200, out); } catch (e) { return send(res, 400, { error: e.message }); }
      }
      return send(res, 404, { error: "Not found" });
    } catch (e) { if (!res.headersSent) send(res, e.message === "Too long" ? 413 : 400, { error: e.message === "Too long" || e.message === "That wasn't readable." ? e.message : "Something went wrong." }); else res.end(); }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { process.loadEnvFile(path.join(HERE, ".env")); } catch { /* no .env file: settings come from the machine */ }
  const open = Boolean(process.env.TAB_PASSWORD) || process.env.DEMO === "true", host = process.env.HOST || (open && process.env.PORT ? "0.0.0.0" : "127.0.0.1"), port = Number(process.env.PORT || 8787);
  if (!open && !["127.0.0.1", "::1", "localhost"].includes(host)) { console.error(`HOST is ${host}, so other computers could reach this. Set TAB_PASSWORD first.`); process.exit(1); }
  let app; try { app = makeApp(); } catch (e) { console.error(e.message); process.exit(1); }
  http.createServer({ requestTimeout: 30_000 }, app).listen(port, host, () => console.log(`AI Tab is at http://${host === "0.0.0.0" ? "localhost" : host}:${port}${process.env.DEMO === "true" ? " (demo, made-up numbers)" : ""}`));
  for (const x of ["SIGTERM", "SIGINT"]) process.on(x, () => process.exit(0)); // anything not saved yet is saved on the way out
}
