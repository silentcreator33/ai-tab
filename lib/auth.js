// One password, one person. Signing in gives the browser a signed pass good for 30 days; the pass can look, but can't buy.
import crypto from "node:crypto";

const LASTS = 30 * 864e5, WINDOW = 15 * 60_000;
export function makeAuth(password) {
  const on = Boolean(password); if (on && password.length < 12) throw new Error("TAB_PASSWORD needs at least 12 characters.");
  // Changing the password changes this, which signs every browser out.
  const secret = on ? crypto.scryptSync(password, "ai-tab pass v1", 32) : null, want = on ? crypto.scryptSync(password, "ai-tab check v1", 32) : null, tries = new Map();
  const sign = (exp) => crypto.createHmac("sha256", secret).update(String(exp)).digest("base64url");
  const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const recent = (k, now) => { const l = (tries.get(k) || []).filter((t) => now - t < WINDOW); if (l.length) tries.set(k, l); else tries.delete(k); return l; };
  return {
    on,
    /** true, false, or "wait" after too many wrong tries (8 from one place, 60 from everywhere). */
    check(given, from, now = Date.now()) {
      if (!on) return false; if (recent(from, now).length >= 8 || recent("*", now).length >= 60) return "wait";
      if (typeof given === "string" && given.length < 500 && crypto.timingSafeEqual(crypto.scryptSync(given, "ai-tab check v1", 32), want)) { tries.delete(from); return true; }
      if (tries.size > 5000) tries.clear(); for (const k of [from, "*"]) tries.set(k, [...recent(k, now), now]); return false;
    },
    pass(now = Date.now()) { const exp = now + LASTS; return { value: `${exp}.${sign(exp)}`, seconds: LASTS / 1000 }; },
    ok(cookie, now = Date.now()) { if (!on) return false; const [exp, sig] = String(cookie || "").split("."); return Boolean(exp && sig) && /^\d+$/.test(exp) && Number(exp) > now && same(sig, sign(exp)); },
  };
}
