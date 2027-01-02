# AI Tab

What you're spending on every AI company, on one page you run yourself. Where a company allows it, you can buy more credit from the same page.

<img src="docs/screenshot.png" alt="The AI Tab page: a monthly total, then each company with what it has cost and what is left" width="360">

*Made-up numbers from the demo.*

## Try it

You need [Node](https://nodejs.org) 20.12 or newer. There is nothing to install.

```
git clone https://github.com/silentcreator33/ai-tab
cd ai-tab
DEMO=true node server.js
```

Open http://localhost:8787.

## Use it for real

1. Copy `.env.example` to `.env`.
2. Fill in the keys you have. Skip the rest.
3. Run `node server.js`.

| Company | Spending | Balance | Buy from the page | Key it needs |
|---|---|---|---|---|
| Claude | By day and model | You type it once, then it counts down | Link | Admin key. Your account must be set up as an organization |
| ChatGPT | By day and model | You type it once, then it counts down | Link | Admin key |
| Grok | By day and model | Yes | Yes | Management key and team ID |
| DeepInfra | By month and model | Yes | Yes | Normal key |
| OpenRouter | By day and model, last 30 days | Yes | Link | Management key, read-only |
| Gemini, SubQ | From your own apps' reports | You type it once, then it counts down | Link | None |
| Meta AI | From your own apps' reports | None: Meta bills each day for what you used | Link | None |
| Any other you add | From your own apps' reports | You type it once, then it counts down | Your link | None |

Days are UTC, because that's how the companies bill.

**Status:** built from each company's published documentation and tested against pretend versions of them. If a real account gives you a number that doesn't match the company's own page, please open an issue (without your keys).

## Your companies

At the bottom of the page, hide the companies you don't use. "Other AIs" has a list of more to add in one tap (Together, Groq, Mistral and so on), and room for one that isn't listed. One you add fills in from your own apps' reports and the balance you type. A company that has cost you something this month always shows, hidden or not.

You can also install the page as an app: in your phone's browser menu, choose "Add to Home screen".

## Buying

Buying is off until you set `ALLOW_BUYING=true` and a `TAB_PASSWORD`. Then:

- You see the company and the amount, and type your password, every time.
- There is a limit per purchase (`BUY_MAX_ONCE`, $25) and per 24 hours (`BUY_MAX_DAY`, $50).
- One press buys once. If a company doesn't clearly answer, the page tells you to check their site and never tries again by itself.
- The company charges the card you already saved with them. This app never sees a card number.

It can't be undone from here, and you are responsible for what you buy.

## Report from your own apps

Google and Meta don't offer a simple way to read what you've spent. Your own apps can report it instead. Set a `REPORT_TOKEN`, then after each AI call:

```
curl -X POST https://your-tab/api/report \
  -H "Authorization: Bearer $REPORT_TOKEN" -H "Content-Type: application/json" \
  -d '{"provider":"gemini","model":"gemini-flash","app":"my-site","usd":0.0021}'
```

`provider` is one of `claude`, `chatgpt`, `grok`, `deepinfra`, `openrouter`, `gemini`, `meta`, `subq`, or the id of a company you added (its name in small letters, with dashes for spaces). A name the tab hasn't seen before shows up as a company by itself. For a company that already gives its own numbers, reports are only used to show which app spent it, so nothing is counted twice.

## Put it online

There's a `Dockerfile`. Wherever you run it:

- Set `TAB_PASSWORD`. Without one the page only opens on the same computer.
- Use https. Set `BEHIND_PROXY=true` if your host puts its own front door before the app (Cloud Run and most others do).
- Keep `/data` on a disk that survives restarts. It holds your totals and the record of purchases that the daily limit counts from.
- Run one copy at a time.
- Put the keys in your host's secret store, not in the image.

## Your keys

These keys can read your billing, and some can spend. They stay on your server, are never sent to the page or written to the data file, and are taken out of error messages. See [SECURITY.md](SECURITY.md).

## Add a company

Everything about a company is one entry in `lib/providers.js`: how to read it, and how to buy if it can. Pull requests are welcome. Please add a pretend version of it to `test/tab.test.js`.

## License

MIT
