// Buying more credit. The rules, in order: off unless you turned it on; your password every time; a limit per purchase and
// per day; one press buys once; and when a company doesn't clearly answer, it is never tried again by itself.
import crypto from "node:crypto";
import { byId, connected, scrub } from "./providers.js";

const LIVES = 2 * 60_000;
export function makeBuying({ env, store, settings, fetchImpl = fetch }) {
  const tickets = new Map();
  // Everything that did, or might have, cost money in the last 24 hours. "Not sure" counts as spent.
  const spentToday = (now) => store.data.buys.filter((b) => now - b.at < 864e5 && b.status !== "failed").reduce((a, b) => a + b.cents, 0);
  const check = (id, cents, now) => {
    const p = byId(id); if (!settings.buying) throw new Error("Buying is turned off. Set ALLOW_BUYING=true to turn it on.");
    if (!p?.buy || !connected(p, env)) throw new Error("That company can't be bought from here.");
    if (!Number.isInteger(cents) || cents < 100) throw new Error("The smallest purchase is $1.");
    if (cents > settings.maxOnce * 100) throw new Error(`Your limit is $${settings.maxOnce} at a time.`);
    if (spentToday(now) + cents > settings.maxDay * 100) throw new Error(`That would pass your limit of $${settings.maxDay} in 24 hours.`);
    return p;
  };
  return {
    /** Step one: nothing is bought. Gives back what would be, and a ticket good for one use in the next two minutes. */
    quote(id, cents, now = Date.now()) {
      const p = check(id, cents, now); for (const [k, t] of tickets) if (now > t.until) tickets.delete(k); if (tickets.size > 50) tickets.clear();
      const ticket = crypto.randomBytes(24).toString("base64url"); tickets.set(ticket, { id, cents, until: now + LIVES }); return { ticket, company: p.company, name: p.name, cents };
    },
    /** Step two: the password was right (server.js checked), so buy it. */
    async confirm(ticket, now = Date.now()) {
      const t = tickets.get(ticket); tickets.delete(ticket); if (!t || now > t.until) throw new Error("That took too long. Nothing was bought. Start again.");
      const p = check(t.id, t.cents, now), row = { at: now, id: t.id, cents: t.cents, status: "unsure" };
      store.data.buys.push(row); store.data.buys = store.data.buys.slice(-500); store.save(); // written down before any money moves
      try { const r = await p.buy(env, t.cents, { fetchImpl }); row.status = r.status; store.save(); return { ...row, url: r.url || "" }; }
      catch (e) { row.status = e.unsure ? "unsure" : "failed"; row.why = scrub(e.message, env).slice(0, 300); store.save(); return { ...row }; }
    },
  };
}
