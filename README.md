# Shop For Me! 🎁

**Your wishlist shouldn't have to live in (or look as ugly as) Amazon.**

Bring your AI agent, get one good-looking link, and let friends and family shop for you. No accounts needed.

- **Try it:** https://wishlist.shopforme.workers.dev
- **Sample list:** https://wishlist.shopforme.workers.dev/l/demo
- **Free to use.** If it's useful, you can [buy me a coffee on Ko-fi](https://ko-fi.com/matterramun).

![A sample wishlist with real products, a photo and price on each gift, Amazon and brand-shop buttons, and a "pick one" pair of coffee gifts](docs/sample-list.png)

*A sample list ([live here](https://wishlist.shopforme.workers.dev/l/demo)). Each gift has a photo, a price, and links to Amazon and the maker's own shop. "Pick one" groups stop people buying two of the same kind of thing. Product photos belong to their shops.*

## How it works

1. Tell your agent (ChatGPT, Claude or any other) to read `/agent.md` and help you make a wishlist. Or build one by hand at `/edit`.
2. You get two links: one to share, and one for you that hides who is getting what, so gifts stay a surprise.
3. People tap **I'll get this**, so nobody buys the same gift twice.

Have an Amazon wishlist? Paste its link into the editor and it brings in every gift with its real link, picture and price, no chatbot needed. Chatbots that can't publish for you give you a list to paste into the editor. Your agent can also check your Amazon list now and then and mark gifts that were bought there.

## Run your own copy

It's one small Node program with a SQLite file for storage. No build step, no dependencies to install. Run it wherever is convenient for you: a VPS, a home server, a container host or a platform that runs Node. You need **Node 24 or newer**.

```sh
git clone https://github.com/matterramun/shop-for-me.git
cd shop-for-me
npm test                                   # optional
ADMIN_KEY=<long random text> \
DB_FILE=/var/lib/shop-for-me/data.sqlite \
TRUST_PROXY=1 \
npm start -- --host 127.0.0.1 --port 8080
```

Then:

1. **Put HTTPS in front of it.** Use any reverse proxy (Caddy, nginx, your host's load balancer) and point it at the port above. Use HTTPS: browsers only allow the Copy buttons on secure pages, and edit links should not travel in the clear.
2. **Keep the database file on disk that survives restarts.** That one file is everything: lists, claims, uploaded photos and feedback. Back it up by copying it (or with `sqlite3 data.sqlite ".backup copy.sqlite"` while running).
3. **Keep it running** with systemd, your host's process manager or a container restart policy.

| Setting | What it does |
| --- | --- |
| `ADMIN_KEY` | Any long random text. Opens your private inbox for feedback, reports and visit counts at `/inbox#<ADMIN_KEY>`, and lets you remove reported lists. Optional but recommended. |
| `DB_FILE` | Where the database lives. Default: `data/dev.sqlite` in the project folder. |
| `TRUST_PROXY` | Set to `1` when a reverse proxy is in front, so daily limits count each visitor separately instead of counting the proxy as one visitor. Don't set it when visitors reach the program directly. |
| `AMAZON_LOOKUP` | `on` lets the link lookup read an Amazon product page, and the editor import a shared Amazon wishlist, for names, pictures and prices. Amazon's terms don't allow automatic reading of its pages, so it is off by default. It can also be blocked from some servers. |
| `AMAZON_TAG` | Optional. Your Amazon Associates tag. Empty means no affiliate links (the hosted site doesn't use any). |
| `APPROX_PRICES` | `on` shows rounded "About $40" prices on Amazon gifts when a tag is set. Amazon's rules don't allow this, so the default is off. |

**Before you share your site**, change the parts that are mine:

- `public/index.html` and `public/list.html`: the Ko-fi link.
- `src/agent-guide.js` and `public/`: the text agents and visitors see.

The code also runs unchanged on Cloudflare Workers with a D1 database (that is how the public site runs; see `wrangler.toml`), or on any host that gives it a request handler and a SQLite-compatible database. The interface it needs is small and described in `docs/DETAILS.md`.

## License

[GNU AGPL v3 or later](LICENSE). You can use, change and host it. If you run a modified copy as a public site, the AGPL requires you to offer your visitors the source code of your version. The Ko-fi logo belongs to Ko-fi and is not covered by this license.

## More

[docs/DETAILS.md](docs/DETAILS.md) covers the files, affiliate links, photos, spam limits, backups and the API.
