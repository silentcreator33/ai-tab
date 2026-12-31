// One password, one person. Signing in gives the browser a signed pass good for 30 days; the pass can look, but can't buy.
import crypto from "node:crypto"; import { promisify } from "node:util";

/** Checking a password is slow on purpose. Off to the side, so the page keeps answering meanwhile. */
const slow = promisify(crypto.scrypt);
const LASTS = 30 * 864e5, WINDOW = 15 * 60_000, EACH = 8, CROWD = 60, MOST = 5000;
/** One home or phone line can hold a huge block of the newer, longer addresses, so those count by their first half. */
const place = (from) => (/^[\da-f]*:[\da-f:]+$/i.test(from) && !/^::/.test(from) ? from.split(":").slice(0, 4).join(":") : from);
/** out: passes that were signed out, kept until they would have run out anyway. Saved with the rest, so a restart doesn't forget. */
export function makeAuth(password, out = {}) {
  const on = Boolean(password); if (on && password.length < 12) throw new Error("TAB_PASSWORD needs at least 12 characters.");
  // Changing the password changes this, which signs every browser out.
  const secret = on ? crypto.scryptSync(password, "ai-tab pass v1", 32) : null, want = on ? crypto.scryptSync(password, "ai-tab check v1", 32) : null, tries = new Map();
  const sign = (text) => crypto.createHmac("sha256", secret).update(text).digest("base64url");
  const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const recent = (k, now) => { const l = (tries.get(k) || []).filter((t) => now - t < WINDOW); if (l.length) tries.set(k, l); else tries.delete(k); return l; };
  const read = (cookie, now) => { const [exp, id, sig] = String(cookie || "").split("."); return on && exp && id && sig && /^\d+$/.test(exp) && Number(exp) > now && same(sig, sign(`${exp}.${id}`)) && !Object.hasOwn(out, id) ? { exp: Number(exp), id } : null; };
  return {
    on,
    /** true, false, or "wait" after too many wrong tries: 8 from one place. When 60 have come from everywhere, each place
     *  gets 2, so a crowd guessing gets almost nowhere and still can't shut the owner out. */
    async check(given, from, now = Date.now()) {
      from = place(String(from)); if (!on) return false; if (recent(from, now).length >= (recent("*", now).length >= CROWD ? 2 : EACH)) return "wait";
      // Counted before the slow part, so many guesses sent at once can't slip past the limit.
      for (const k of [from, "*"]) { const l = [...recent(k, now), now].slice(-CROWD); tries.delete(k); tries.set(k, l); }
      // Full: the places that have been quiet longest go first. The count from everywhere was just touched, so it stays.
      for (const k of tries.keys()) { if (tries.size <= MOST) break; tries.delete(k); }
      if (typeof given !== "string" || given.length >= 500 || !crypto.timingSafeEqual(await slow(given, "ai-tab check v1", 32), want)) return false;
      tries.delete(from); tries.set("*", recent("*", now).slice(0, -1)); return true;
    },
    pass(now = Date.now()) { const t = `${now + LASTS}.${crypto.randomBytes(12).toString("base64url")}`; return { value: `${t}.${sign(t)}`, seconds: LASTS / 1000 }; },
    ok(cookie, now = Date.now()) { return Boolean(read(cookie, now)); },
    /** Which signed-in browser this is, for counting its wrong tries on its own. */
    who(cookie, now = Date.now()) { return read(cookie, now)?.id || ""; },
    /** Ends one pass for good, wherever a copy of it went. */
    end(cookie, now = Date.now()) { const p = read(cookie, now); for (const k of Object.keys(out)) if (out[k] < now) delete out[k]; if (p) out[p.id] = p.exp; return Boolean(p); },
  };
}
