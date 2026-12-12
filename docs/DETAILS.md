# Shop For Me!: technical notes

The short version is in the main [README](../README.md). This is the detail.

"Your wishlist shouldn't have to live in (or look as ugly as) Amazon."

Make a list by hand at `/edit`, or have any AI agent read `/agent.md` and publish one. Either way you get a link to share. Friends and family claim gifts without accounts.

## Run it on this computer

Needs Node 24 or newer. Nothing to install.

```sh
node dev/serve.mjs --host <LAN or Tailscale IP> --port 8796
node --test test/*.test.mjs
AMAZON_TAG=yourname-20 ADMIN_KEY=something-secret node dev/serve.mjs   # with affiliate links and admin
```

A sample list is at `/l/demo`.

## Files

| File | What it is |
| --- | --- |
| `src/worker.js` | The server: one `fetch(request, env)` handler. |
| `src/validate.js` | Checks lists before saving them. |
| `src/preview.js` | Reads a pasted product link for name, picture and price. |
| `src/amazon-list.js` | Reads a shared Amazon wishlist (gifts, links, pictures, prices). |
| `src/affiliate.js` | Adds the Amazon affiliate tag and decides which prices show. |
| `src/amazon.js` | Gets prices and photos from Amazon's API. |
| `src/photos.js` | Stores photos people upload. |
| `src/agent-guide.js` | The instructions agents read at `/agent.md`. |
| `public/` | Home page, editor, list page, styles, celebrations. |
| `schema.sql` | The database tables. |
| `dev/serve.mjs` | Runs the site with plain Node and a SQLite file. Also the way to self-host (`npm start`). |

## Hosting

The public site is **https://wishlist.shopforme.workers.dev**. It runs on Cloudflare Workers with a D1 database (`wrangler.toml` holds that setup). To run your own copy, see "Run your own copy" in the main README.

**What the server needs.** `src/worker.js` exports `fetch(request, env)`. `env` must hold:

- `DB`: a D1-style database (`prepare(sql).bind(...).run()/first()/all()`, plus `batch`), with the tables in `schema.sql`. `dev/serve.mjs` wraps `node:sqlite` to match.
- `ASSETS`: an object with `fetch(request)` that serves the files in `public/`. Pages are served from there directly; only `/api`, `/l/<id>`, `/img/<id>` and `/agent.md` reach the worker.
- Optional: `ADMIN_KEY`, `AMAZON_TAG`, `APPROX_PRICES`, `AMAZON_CLIENT_ID`, `AMAZON_CLIENT_SECRET`, and `checkHost(hostname)` (a DNS check that stops link lookups reaching private networks; Cloudflare doesn't need it).
- The visitor's address in the `CF-Connecting-IP` request header, for the daily limits.

**Backups.** Copy the SQLite file.

## Amazon lookups

With `AMAZON_LOOKUP=on` (an environment variable, or a `[vars]` entry), the link lookup reads an Amazon `/dp/` product page and returns its name, main picture and price. The picture is the address on Amazon's own server; the site never stores it. Amazon's terms don't allow automatic reading of its pages, so this is off by default, and Amazon may block a server that does it often. When it fails you get the name from the address and a note. The hosted site has it on.

**Importing a wishlist.** The editor's "Have an Amazon wishlist?" box calls `/api/amazon-list?url=<shared list link>` (limited to 10 a day per visitor). It reads the list page and its "show more" pages (up to 10 pages or 100 gifts) and returns each gift's short name, `/dp/` link, picture and price. Importing the same list again only adds new gifts, matched by Amazon product code. The list must be shared, not private. `src/amazon-list.js` holds the parser, tested on made-up pages in `test/amazon-list.test.mjs`.

## Affiliate links (optional)

The hosted site doesn't use affiliate links: it is funded through Ko-fi. The feature remains for anyone who wants it.

Set `AMAZON_TAG` to your Amazon Associates tag. Every amazon.com link on every list then gets it, replacing any other tag. Saved lists aren't changed.

What Amazon gifts show while a tag is set:

| | Without the Amazon API | With the Amazon API |
| --- | --- | --- |
| Price | "About $40", or nothing if `APPROX_PRICES` is `off` | Amazon's price, with the time it was checked |
| Photo | Only your own or another site's | Amazon's |

Amazon's [program rules](https://affiliate-program.amazon.com/help/operating/policies), as read on 2026-12-10:

- Prices may only come from Amazon's links or API. **`APPROX_PRICES = "on"` breaks this rule** Set it to `"off"` to follow the rule. Amazon reviews a site before fully accepting an affiliate, and can close the account.
- Showing other shops' prices next to Amazon's has its own conditions. Those prices are still shown.
- The line "As an Amazon Associate I earn from qualifying purchases" must be shown. The home page carries it; wishlists with Amazon links say "Buying through these Amazon links helps keep this site free" in the footer. The US [FTC guidance](https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking) expects such notices near the links themselves.
- You may not encourage your own friends or relatives to buy through your links.

### Amazon API

Needs a fully accepted Associates account with [10 qualifying sales in the past 30 days](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/introduction). In Associates Central: Tools, Creators API, Create Application. Then set the secrets `AMAZON_CLIENT_ID` and `AMAZON_CLIENT_SECRET`. Written from Amazon's documentation and tested against a stand-in; **never run against the real API**.

## Header color

The editor has a **Header color** picker: eight dark colors (forest, plum, navy, burgundy, teal, indigo, brown, charcoal), or "Match style" to follow the theme. A list stores just the name (`"color": "plum"`). Only those names are accepted, so the header text always has enough contrast. `test/color.test.mjs` checks every color against WCAG AA (4.5:1) for all header text, including under the decorative dots. To add a color, add it to `COLORS` in `src/validate.js`, to the `--c-*` variables and `data-color` rules in `public/styles.css`, to the editor radios in `public/edit.html`, and to the list in `public/import.js`. The test fails if one is missing or too light.

## Photos

People can upload their own photo for a gift. The browser shrinks it to at most 200 KB, which also removes location data, and it is stored in the database. This uses storage faster than text: every 500 MB holds roughly 5,000 to 10,000 photos. If that fills up, move photos to object storage.

Uploaded photos, and pictures and shop prices from other sites, stay visible when affiliate links are on.

## Feedback

Every page links to `/feedback`. Read it, along with reported lists, in the private inbox at `/inbox#<ADMIN_KEY>`. Nothing notifies you, so check it now and then.

### Visit counts

The same inbox shows how many times each page was viewed (today, 7 days, 30 days), which sites sent visitors, and how often key actions happened (list created, gift claimed, Amazon list imported, feedback sent). The numbers are views, not people.

The site stores one number per day, per page, per referring site name (like `google.com`) in the `hits` table. It keeps no cookies, addresses, list ids or per-visitor records. `public/hit.js` sends the count and is skipped for Do Not Track, for the owner's `?owner` view, and for anyone who runs `localStorage.setItem('wishlist.nostats', '1')` in their browser. Known bots are left out. To turn counting off entirely, remove the `hit.js` script tags from the pages in `public/`.

## Spam and abuse

One visitor can create 10 lists, look up 100 links, upload 50 photos, send 5 reports and 5 feedback messages a day. To see reports and remove a list:

```sh
curl -H "Authorization: Bearer $ADMIN_KEY" https://<site>/api/admin/reports
curl -X DELETE -H "Authorization: Bearer $ADMIN_KEY" https://<site>/api/lists/<id>
```

## Got it

In the editor, **Got it** marks a gift as already covered (`"got": true`). Shoppers see "Already covered" and the server refuses new claims on it, or on the alternatives in its "pick one" group. `/agent.md` also tells agents to offer to check a person's Amazon list for gifts that were bought there and mark them. Agents must never name who bought a gift, or which gifts were bought, without asking the person twice.

## Chatbots that can't publish

Many chat apps can read pages but can't send a POST. `/agent.md` tells them to give the person a JSON code block, which they paste at `/edit#paste` (`public/import.js`). The editor then fetches pictures from any non-Amazon shop links.

For later changes, the editor has **Copy my list for my chatbot**: it copies the current list (with each gift's `id`) plus short instructions. The chatbot replies with the whole updated list, and **Paste my list** updates gifts that match by `id` (or name) and adds new ones. Pasting never removes a gift.

## Link lookup

Pasting a link fills in what the shop's page offers. Amazon forbids automatic reading, so for Amazon links only the name is guessed from the address. Some shops block lookups or leave out the price.

## Edit links

There are no accounts, so the edit link is the only way to change a list. The editor offers to email it to yourself and remembers it on that device. If all copies are lost, it can't be recovered.

## Known limits

- "Hide who's getting what" is on the honor system: the owner can switch it off.

See [MARKET.md](MARKET.md) for the competition.

## Search engines and link previews

Only the home page may appear in search results. Lists, the editor, the feedback page and the inbox send `X-Robots-Tag: noindex` (see `public/_headers`), so a shared list never gets listed. API replies are marked the same way.

The home page's description, Open Graph tags, canonical link, `public/robots.txt` and `public/sitemap.xml` name the public site, `https://wishlist.shopforme.workers.dev`. If you host your own copy, replace that address with yours in those four files, or delete the tags. `public/preview.png` is the 1200×630 image shown when the link is shared.
