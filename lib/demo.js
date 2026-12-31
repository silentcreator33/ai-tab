// Made-up numbers, for trying the page without a single key. Every name and amount here is invented.
const DAY = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 10);
export const DEMO_ENV = { ANTHROPIC_ADMIN_KEY: "demo-key", OPENAI_ADMIN_KEY: "demo-key", XAI_MANAGEMENT_KEY: "demo-key", XAI_TEAM_ID: "demo-team", DEEPINFRA_API_KEY: "demo-key" };
export function fillDemo(data, now) {
  let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647), make = (ms, k) => { const o = []; for (let i = 0; i < 60; i++) for (const [m, w] of ms) o.push({ date: iso(now - i * DAY), model: m, usd: Math.round(r() * w * k * (i % 7 < 2 ? 0.4 : 1) * 1e4) / 1e4 }); return o; };
  const seen = (days, balance = null, more = {}) => ({ at: now, days, balance, note: "", error: "", ...more });
  data.seen.claude = seen(make([["Sonnet", 1], ["Opus", 0.7]], 1.6)); data.seen.chatgpt = seen(make([["GPT Mini", 1], ["GPT Large", 0.5]], 0.6)); data.seen.grok = seen(make([["Grok", 1]], 0.7), { usd: 3.4 }); data.seen.deepinfra = seen(make([["DeepSeek Flash", 1], ["Nemotron", 0.6]], 0.12), { usd: 18.22 });
  data.typed.claude = { usd: 60, date: iso(now - 9 * DAY), spentThatDay: 0 }; for (let i = 0; i < 40; i++) data.reports[`${iso(now - i * DAY)}|gemini|gemini-flash|${i % 3 ? "My website" : "Side project"}`] = Math.round(r() * 3000) / 1e4;
  data.buys.push({ at: now - 6 * DAY, id: "deepinfra", cents: 2000, status: "bought" });
}
