// The page. Text from the companies only ever goes in as text, never as HTML.
const app = document.getElementById("app"), box = document.getElementById("box"), tip = document.getElementById("tip");
const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k === "class") n.className = v; else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (k in n && typeof v !== "string") n[k] = v; else n.setAttribute(k, v); } n.append(...kids.flat().filter((x) => x != null && x !== false && x !== "")); return n; };
const usd = (n) => { const a = Math.abs(n), s = a > 0 && a < 0.01 ? "under 1¢" : `$${a.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; return n < 0 && a >= 0.005 ? `-${s}` : s; };
const when = (d, o = { month: "short", day: "numeric" }) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
// The tab's day is the companies' day (UTC). This is when it turns over on your own clock, such as "6 PM".
const resetsAt = new Date(new Date().setUTCHours(24, 0, 0, 0)).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":00", "");
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} minute${m === 1 ? "" : "s"} ago` : m < 2880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
async function api(path, body) { let r; try { r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json", "X-Tab": "1" }, body: JSON.stringify(body) } : {}); } catch { throw Object.assign(new Error("Can't reach the tab."), { lost: true }); } const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || "Something went wrong."), { signIn: d.signIn, status: r.status }); return d; }

const remember = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
let look = remember("look"); if (look !== "light" && look !== "dark") look = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"; document.documentElement.dataset.look = look;
const flip = () => { look = look === "dark" ? "light" : "dark"; remember("look", look); document.documentElement.dataset.look = look; load(); };

function door(msg) {
  const pw = el("input", { class: "field", type: "password", id: "pw", autocomplete: "current-password", required: true }), err = el("p", { class: "bad", role: "alert" }, msg || "");
  app.replaceChildren(el("form", { class: "door", onsubmit: async (e) => { e.preventDefault(); try { await api("/api/sign-in", { password: pw.value }); load(); } catch (x) { err.textContent = x.message; pw.select(); } } }, el("h2", {}, "AI Tab"), el("label", { for: "pw" }, "Password"), pw, el("div", { class: "acts" }, el("button", { class: "go" }, "Sign in")), err)); pw.focus();
}

function draw(t) {
  const name = (id) => t.list.find((p) => p.id === id)?.name || id, seen = t.list.filter((p) => !p.hidden), tucked = t.list.filter((p) => p.hidden), on = seen.filter((p) => p.from !== "none"), off = seen.filter((p) => p.from === "none");
  const change = (body) => async () => { try { await api("/api/company", body); load(); } catch (x) { show(el("h2", {}, "That didn't work"), el("p", {}, x.message), el("div", { class: "acts" }, el("button", { class: "go", type: "button", onclick: shut }, "OK"))); } };
  // Hiding is for companies you don't use: one that has cost you something this month always shows.
  const hide = (p) => (p.month > 0 ? null : el("button", { class: "plain", type: "button", "data-hide": p.id, onclick: change({ action: "hide", id: p.id }) }, "Hide"));
  const sums = t.days.map((d) => Object.values(d.by).reduce((a, b) => a + b, 0)), top = Math.max(...sums, 0), step = top > 0 ? [1, 2, 5, 10].map((k) => k * 10 ** Math.floor(Math.log10(top / 2))).find((k) => top / k <= 3) || top : 1;
  const point = (b, d, i) => { tip.replaceChildren(el("strong", {}, `${when(d.date)}: ${usd(sums[i])}`), ...Object.entries(d.by).sort((x, y) => y[1] - x[1]).map(([id, v]) => el("div", {}, `${name(id)} ${usd(v)}`))); tip.hidden = false; const r = b.getBoundingClientRect(); tip.style.left = `${Math.min(Math.max(8, r.left - 60), innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${Math.max(8, r.top - tip.offsetHeight + 20)}px`; };
  const bars = t.days.map((d, i) => { const bar = el("i"); bar.style.height = `${top ? (sums[i] / top) * 100 : 0}%`; const b = el("button", { type: "button", "aria-label": `${when(d.date)}, ${usd(sums[i])}`, onmouseenter: () => point(b, d, i), onfocus: () => point(b, d, i), onclick: () => point(b, d, i), onmouseleave: () => { tip.hidden = true; }, onblur: () => { tip.hidden = true; } }, bar); return b; });
  const grid = top ? [1, 2, 3].map((k) => k * step).filter((v) => v <= top).map((v) => { const g = el("div", { class: "grid", "aria-hidden": "true" }, el("span", {}, `$${v < 1 ? v.toFixed(2) : v}`)); g.style.bottom = `${(v / top) * 100}%`; return g; }) : [];
  const line = (p) => el("li", { "data-id": p.id }, el("div", { class: "row" }, el("span", {}, p.name), el("span", { class: "dots" }), el("b", {}, p.never ? "Not read yet" : usd(p.month))),
    el("div", { class: "under" }, p.balance ? el("span", { class: p.low ? "low" : "quiet" }, `${p.balance.exact ? "" : "About "}${usd(p.balance.usd)} left${p.low ? ", running low" : ""}`) : null,
      p.billedAfter ? el("span", { class: "quiet small", "data-today": p.id }, `${usd(p.today || 0)} today, billed daily (resets ${resetsAt})`) : !p.balance || !p.balance.exact ? el("button", { class: "plain", type: "button", onclick: () => typeBox(p) }, p.balance ? "Correct it" : "Add your balance") : null,
      hide(p),
      p.buyHere ? el("button", { class: "buy", type: "button", onclick: () => buyBox(p, t) }, "Buy more") : p.buyUrl ? el("a", { class: "buy", href: p.buyUrl, target: "_blank", rel: "noreferrer" }, "Buy on their site") : null),
    p.error ? el("p", { class: "bad small" }, `${p.error}${p.at ? ` Showing numbers from ${ago(p.at)}.` : ""}`) : null, p.note ? el("p", { class: "quiet small" }, p.note) : null);
  const ask = off.filter((p) => p.canRead), wait = off.filter((p) => !p.canRead), newest = Math.max(0, ...t.list.map((p) => p.at));
  app.replaceChildren(...[
    el("div", { class: "top" }, el("h1", {}, "AI Tab"), el("button", { class: "plain", type: "button", onclick: flip }, look === "dark" ? "Light" : "Dark"), t.signedIn ? el("button", { class: "plain", type: "button", onclick: async () => { await api("/api/sign-out", {}); door(); } }, "Sign out") : null),
    t.demo ? el("p", { class: "say" }, "This is a demo. Every number here is made up.") : null,
    el("div", { class: "total", "data-testid": "total" }, usd(t.total)),
    el("p", { class: "quiet" }, `spent so far in ${when(`${t.month}-01`, { month: "long" })}. Last month was ${usd(t.lastMonth)}.${t.pace ? ` At this pace the month ends near ${usd(t.pace)}.` : ""}`),
    el("div", { class: "under" }, el("span", { class: "quiet small" }, newest ? `Checked ${ago(newest)}` : ""), !t.demo && seen.some(needsTyping) ? el("button", { class: "plain", type: "button", "data-testid": "balances", onclick: () => balancesBox(seen.filter(needsTyping)) }, "Set my balances") : null, el("button", { class: "plain", type: "button", onclick: async (e) => { e.target.disabled = true; e.target.textContent = "Checking…"; try { await api("/api/refresh", {}); } catch { /* load() says what's wrong */ } load(); } }, "Check again")),
    on.length ? el("ul", { class: "tab" }, on.map(line)) : el("p", { class: "say" }, "No companies are connected yet. Add a key for one below and it shows up here."),
    top > 0 ? el("section", {}, el("h2", {}, "Each day, last 30 days"), el("div", { class: "chart" }, grid, bars), el("div", { class: "ends" }, el("span", {}, when(t.days[0].date)), el("span", {}, "Today")), t.list.some((p) => p.id === "deepinfra" && p.connected) ? el("p", { class: "quiet small" }, "DeepInfra only gives month totals, so its days start from when you connected it.") : null,
      el("details", {}, el("summary", {}, "See the days as a table"), el("table", {}, el("tr", {}, el("th", {}, "Day"), el("th", {}, "Spent")), [...t.days].map((d, i) => [d, sums[i]]).reverse().map(([d, s]) => el("tr", {}, el("td", {}, when(d.date)), el("td", {}, usd(s))))))) : null,
    t.models.length ? el("section", {}, el("h2", {}, "Which models cost the most this month"), el("table", {}, t.models.slice(0, 8).map((m) => el("tr", {}, el("td", {}, m.model), el("td", {}, name(m.provider)), el("td", {}, usd(m.usd)))))) : null,
    t.apps.length ? el("section", {}, el("h2", {}, "Which of your apps spent it this month"), el("p", { class: "quiet small" }, "Only counts apps you've set up to report."), el("table", {}, t.apps.map((a) => el("tr", {}, el("td", {}, a.app), el("td", {}, usd(a.usd)))))) : null,
    t.buys.length ? el("section", {}, el("h2", {}, "Bought from here"), el("table", {}, t.buys.map((b) => el("tr", {}, el("td", {}, new Date(b.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })), el("td", {}, `${name(b.id)}: ${({ bought: "bought", charging: "sent to your card", checkout: "checkout opened", failed: "failed, nothing bought", unsure: "not sure, check their site" })[b.status] || b.status}`), el("td", {}, usd(b.cents / 100)))))) : null,
    ask.length ? el("section", {}, el("h2", {}, "Not connected"), el("ul", { class: "tab" }, ask.map((p) => el("li", {}, el("strong", {}, p.name), el("p", { class: "quiet small" }, p.keyHelp), el("p", { class: "small" }, `Set ${p.needs.join(" and ")} on your server. `, el("a", { href: p.keyUrl, target: "_blank", rel: "noreferrer" }, "Get the key")), hide(p))))) : null,
    wait.length ? el("section", {}, el("h2", {}, "Waiting on your own apps"), el("ul", { class: "tab" }, wait.map((p) => el("li", {}, el("strong", {}, p.name), el("p", { class: "quiet small" }, p.note), p.buyUrl ? el("p", { class: "small" }, el("a", { href: p.buyUrl, target: "_blank", rel: "noreferrer" }, `Open ${p.company}'s billing page`)) : null, el("div", { class: "under" }, p.billedAfter ? null : el("button", { class: "plain", type: "button", onclick: () => typeBox(p) }, "Add your balance"), hide(p), p.added ? el("button", { class: "plain", type: "button", onclick: change({ action: "remove", id: p.id }) }, "Remove") : null))))) : null,
    t.demo ? null : el("section", { "data-testid": "yours" }, el("h2", {}, "Your companies"), el("p", { class: "quiet small" }, "Hide the ones you don't use. Other AIs has more to pick from, and room for one that isn't listed. One you add fills in from your own apps' reports and the balance you type."),
      tucked.length ? el("ul", { class: "tab" }, tucked.map((p) => el("li", {}, el("div", { class: "under" }, el("span", { class: "quiet" }, `${p.name} is hidden`), el("button", { class: "plain", type: "button", "data-show": p.id, onclick: change({ action: "show", id: p.id }) }, "Show"))))) : null,
      el("div", { class: "under" }, el("button", { class: "plain", type: "button", "data-testid": "add", onclick: () => addBox(t.more || []) }, "Other AIs"))),
  ].filter(Boolean));
}

const show = (...kids) => { box.replaceChildren(...kids.filter(Boolean)); if (!box.open) box.showModal(); };
const shut = () => { box.close(); };
function typeBox(p) {
  const f = el("input", { class: "field", id: "bal", inputmode: "decimal", placeholder: "0.00", autocomplete: "off" }), err = el("p", { class: "bad", role: "alert" });
  show(el("h2", {}, `How much is left at ${p.company}?`), el("p", { class: "quiet" }, `${p.name} doesn't say, so type what their billing page shows. The tab counts down from there as you spend.`), el("form", { onsubmit: async (e) => { e.preventDefault(); try { await api("/api/balance", { id: p.id, usd: Number(f.value.replace(/[$,\s]/g, "") || NaN) }); shut(); load(); } catch (x) { err.textContent = x.message; } } }, el("label", { for: "bal" }, "Dollars left"), f, err, el("div", { class: "acts" }, el("button", { type: "button", onclick: shut }, "Cancel"), el("button", { class: "go" }, "Save")), el("p", { class: "small" }, el("a", { href: p.buyUrl, target: "_blank", rel: "noreferrer" }, "Open their billing page"))));
}
// A company that doesn't tell the tab what's left: the number is typed once and counted down from there.
const needsTyping = (p) => !p.billedAfter && (!p.balance || !p.balance.exact);
/** Every balance that has to be typed, on one screen, each beside a link to where the number is. */
function balancesBox(list) {
  const err = el("p", { class: "bad", role: "alert" });
  const rows = list.map((p) => { const was = p.balance ? String(p.balance.usd) : "", f = el("input", { class: "field", id: `b-${p.id}`, inputmode: "decimal", placeholder: "0.00", autocomplete: "off", value: was }); return { p, f, was }; });
  show(el("h2", {}, "Set my balances"), el("p", { class: "quiet" }, "These companies don't say what's left, so type what each billing page shows. The tab counts down from there as you spend. Leave any you don't want blank."),
    el("form", { onsubmit: async (e) => { e.preventDefault(); err.textContent = "";
      const todo = rows.filter((r) => r.f.value.trim() !== "" && r.f.value.trim() !== r.was);
      const bad = todo.find((r) => !/^\d+(\.\d+)?$/.test(r.f.value.replace(/[$,\s]/g, "")));
      if (bad) { err.textContent = `${bad.p.name}: type an amount in dollars, like 12.50`; bad.f.focus(); return; }
      for (const r of todo) { try { await api("/api/balance", { id: r.p.id, usd: Number(r.f.value.replace(/[$,\s]/g, "")) }); r.was = r.f.value.trim(); } catch (x) { err.textContent = `${r.p.name}: ${x.message}`; r.f.focus(); load(); return; } }
      shut(); load(); } },
      rows.map((r) => el("div", { class: "bal" }, el("label", { for: `b-${r.p.id}` }, `${r.p.name}, dollars left`), r.f, r.p.buyUrl ? el("p", { class: "small" }, el("a", { href: r.p.buyUrl, target: "_blank", rel: "noreferrer" }, `Open ${r.p.company}'s billing page`)) : null)),
      err, el("div", { class: "acts" }, el("button", { type: "button", onclick: shut }, "Cancel"), el("button", { class: "go" }, "Save"))));
  rows[0]?.f.focus();
}
function addBox(more) {
  const n = el("input", { class: "field", id: "cn", autocomplete: "off", maxlength: 30, required: true }), u = el("input", { class: "field", id: "cu", autocomplete: "off", inputmode: "url", placeholder: "https://" }), err = el("p", { class: "bad", role: "alert" });
  const pick = (m) => el("button", { class: "chip", type: "button", "data-pick": m.id, onclick: async () => { try { await api("/api/company", { action: "add", pick: m.id }); shut(); load(); } catch (x) { err.textContent = x.message; } } }, m.name);
  const group = (title, kind) => { const of = more.filter((m) => m.kind === kind); return of.length ? [el("h3", {}, title), el("div", { class: "chips" }, of.map(pick))] : []; };
  show(el("h2", {}, "Other AIs"), more.length ? el("p", { class: "quiet" }, "Tap one to put it on your tab.") : null, ...group("Run open-source models", "open"), ...group("Make their own models", "own"), el("h3", {}, "One that isn't listed"), el("form", { onsubmit: async (e) => { e.preventDefault(); try { await api("/api/company", { action: "add", name: n.value, buyUrl: u.value.trim() }); shut(); load(); } catch (x) { err.textContent = x.message; } } }, el("label", { for: "cn" }, "Its name"), n, el("label", { for: "cu" }, "Its billing page (optional)"), u, err, el("div", { class: "acts" }, el("button", { type: "button", onclick: shut }, "Cancel"), el("button", { class: "go" }, "Add"))));
}
function buyBox(p, t) {
  const opts = [5, 10, 25, 50, 100].filter((n) => n <= t.maxOnce).slice(-3); let amount = opts[0] || t.maxOnce; const err = el("p", { class: "bad", role: "alert" });
  const other = el("input", { class: "field", id: "amt", inputmode: "decimal", autocomplete: "off", placeholder: "Or type an amount", "aria-label": "Amount in dollars", oninput: () => { amount = Number(other.value.replace(/[$,\s]/g, "")); paint(); } });
  const btns = opts.map((n) => el("button", { type: "button", onclick: () => { amount = n; other.value = ""; paint(); } }, `$${n}`)), paint = () => btns.forEach((b, i) => b.setAttribute("aria-pressed", String(!other.value && opts[i] === amount))); paint();
  show(el("h2", {}, `Buy ${p.name} credit`), el("p", { class: "quiet" }, `Your limits: $${t.maxOnce} at a time, $${t.maxDay} in 24 hours.`), el("div", { class: "picks" }, btns), other, err, el("div", { class: "acts" }, el("button", { type: "button", onclick: shut }, "Cancel"), el("button", { class: "go", type: "button", onclick: async () => { try { sure(p, await api("/api/buy/quote", { id: p.id, cents: Math.round(amount * 100) })); } catch (x) { err.textContent = x.message; } } }, "Next")));
}
function sure(p, q) {
  const pw = el("input", { class: "field", type: "password", id: "bpw", autocomplete: "current-password", required: true }), err = el("p", { class: "bad", role: "alert" }), go = el("button", { class: "go" }, `Buy ${usd(q.cents / 100)}`), no = el("button", { type: "button", onclick: shut }, "Cancel");
  show(el("h2", {}, `Buy ${usd(q.cents / 100)} from ${q.company}?`), el("p", {}, `${q.company} charges the card you saved with them. This page can't undo it. Tax or fees may be added on their side.`), el("form", { onsubmit: async (e) => { e.preventDefault(); if (go.disabled) return; go.disabled = no.disabled = true; go.textContent = "Buying…";
    try { done(p, await api("/api/buy/confirm", { ticket: q.ticket, password: pw.value })); }
    catch (x) { if (x.lost || x.status >= 500) return done(p, { status: "unsure", cents: q.cents }); err.textContent = x.message; go.disabled = no.disabled = false; go.textContent = `Buy ${usd(q.cents / 100)}`; pw.select(); } } }, el("label", { for: "bpw" }, "Your AI Tab password"), pw, err, el("div", { class: "acts" }, no, go))); pw.focus();
}
function done(p, r) {
  const m = { bought: ["Bought", `${usd(r.cents / 100)} is in your ${p.name} account.`], charging: ["Sent", `${p.company} is charging your card for ${usd(r.cents / 100)}. The new balance can take a few minutes to show.`], checkout: ["One more step", `You have no card saved with ${p.company}, so nothing is bought yet. Finish on their payment page.`], failed: ["Not bought", r.why || "It didn't go through."], unsure: ["Not sure it went through", `Check ${p.company}'s billing page before you try again, so you don't pay twice.${r.why ? ` ${r.why}` : ""}`] }[r.status];
  show(el("h2", {}, m[0]), el("p", {}, m[1]), r.status === "checkout" && r.url ? el("p", {}, el("a", { href: r.url, target: "_blank", rel: "noreferrer" }, "Open the payment page")) : null, r.status === "unsure" ? el("p", {}, el("a", { href: p.buyUrl, target: "_blank", rel: "noreferrer" }, "Open their billing page")) : null, el("div", { class: "acts" }, el("button", { class: "go", type: "button", onclick: () => { shut(); load(); } }, "Done")));
}
async function load() { tip.hidden = true; try { draw(await api("/api/tab")); } catch (e) { if (e.signIn) door(); else app.replaceChildren(el("p", { class: "bad" }, e.message), el("button", { class: "plain", type: "button", onclick: load }, "Try again")); } }
load();
