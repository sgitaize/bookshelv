# bookshelv

**English** · [Deutsch](README.de.md)

A small, self-hosted library app for a circle of friends. You scan the barcode on the back of a book, it lands on your shelf with cover and metadata, and from there you can track what you're reading, rate it, and see which of your friends own the same book or thought it was terrible.

I built it for my wife. She reads a lot and tried most of the reading apps out there, but none of them fit: too much social-network noise, tracking everywhere, and nothing that handles the simple question "who did I lend that book to?". So this is the version we actually wanted, running on our own web space.

**Status:** live at [bookshelv.aize-it.de](https://bookshelv.aize-it.de) · iOS on the App Store · Android as APK (Play Store coming) · self-hostable · actively developed

<p>
  <img alt="Home" src="docs/screenshots/home-mobile.png" width="200">
  <img alt="Library" src="docs/screenshots/library-mobile.png" width="200">
  <img alt="Book" src="docs/screenshots/book-mobile.png" width="200">
  <img alt="Profile" src="docs/screenshots/profile-mobile.png" width="200">
</p>

## Get it

| | |
|---|---|
| **iPhone / iPad** | [App Store](https://apps.apple.com/de/app/bookshelv/id6823521958) – works without an account; connect to an instance later if you like |
| **Android** | [APK from GitHub](https://github.com/sgitaize/bookshelv/releases/latest/download/bookshelv.apk) – the app tells you about new versions; Play Store version coming |
| **Browser** | [bookshelv.aize-it.de](https://bookshelv.aize-it.de) or your own instance, installable as a PWA |
| **Your own server** | Docker, shared hosting with Node.js or plain Node – see [Self-hosting](#self-hosting) |

## What it does

Adding books is meant to be quick. On a phone you point the camera at the ISBN barcode (or scan a whole shelf in one go, or straight onto your wishlist; without a connection the app remembers the ISBNs and looks them up later), and bookshelv looks it up in the German National Library (DNB) and Open Library, falling back to the K10plus library union catalogue when the DNB is busy. You can also search by title or author, or type everything in by hand if a book isn't in either catalogue. For each copy you note whether it's printed or an e-book, paperback or hardcover, and whether it has sprayed edges.

For each book you keep a reading status (unread, reading, read, did not finish), your progress in pages or percent, and the dates you started and finished. Favourites end up on a little shelf on your profile, and you can pick a top 5 that shows up right under your name. Reading lists work like playlists: put together "Autumn 26" or "Books for the holiday", reorder them, and keep them private or share them with everyone on the instance. Reviews use half stars, can be marked as containing spoilers, and friends can comment on them. The home page shows what you're currently reading, your to-read pile, and what your friends have been up to. The activity feed lists who added, started, finished, rated or listed which book and when, and every book page shows its own history among your friends.

Coming from another app? The importer reads Goodreads and StoryGraph exports directly, and for anything else (Booky, BookBuddy, a spreadsheet) it guesses the columns and lets you correct them. Books you already have are merged instead of duplicated; when a rating, status or date differs you decide case by case, or tell it to always keep bookshelv's value or always take the other app's. Booky exports are recognised directly, including its lists, favourites and the dates you finished books. Every import shows up in an import history and can be undone with one tap, even weeks later. Going the other way, you can export a CSV in Goodreads format, which almost every reading app can import, in StoryGraph format, or as a plain spreadsheet.

The apps work **without an account**: your library lives on the device (SQLite) and is backed up to your own iCloud or a file. If you want friends, lending and reviews, you connect the app to an instance; your local library is merged into the account without duplicates, and everything stays available offline.

An instance can be invite-only or open for sign-ups (admin setting, with an upper limit). Every user can create invitation links, and there are no e-mail addresses involved, just a username and a password. The admin can block or delete users, reset passwords, review reports and clean up the catalogue.

The interface looks like it came out of a typewriter by default (Courier Prime and Special Elite, both served from your own server), or you switch to a plain modern font. There are seven colour themes, from Night and Paper to Ink, Forest and Rosé, and the choice follows you to every device. The interface is available in German and English. There are native apps for iOS and Android, and the web version installs as a PWA.

## Privacy

The browser only ever talks to your own server. Catalogue searches and cover images are fetched server-side and cached locally, so the DNB and Open Library never see your users' IP addresses. There are no external fonts, CDNs, analytics or tracking. The only cookie is the session cookie, so no cookie banner is needed. Users can export all of their data as JSON and delete their account themselves, and each user decides whether others can see their shelf.

If you run an instance in Germany (or anywhere else that wants an imprint), fill in your details under Admin → Instance. bookshelv then generates an imprint and a privacy policy that matches what the app actually does, at `/legal`, linked from the sign-in page and the settings. Your details stay in your database and never end up in the repository.

## Architecture

<p align="center"><img src="docs/architecture.png" alt="Architecture: browser and native apps talk to a bookshelv instance; the apps carry their own server and local library; the instance talks to catalogues, linked instances and admin push services" width="100%"></p>

<sub>Source: <a href="docs/architecture.mmd">docs/architecture.mmd</a> (Mermaid)</sub>

**How it works**
- **One server, one file.** The backend is Node.js with [Hono](https://hono.dev) and the SQLite driver that ships with Node (`node:sqlite`, Node 22.13+). esbuild bundles it into a single `server.js` without `node_modules`, which is what makes it easy to run on ordinary shared hosting. It needs around 50 MB of RAM, plus roughly 30 KB of disk per book for the cover.
- **The frontend** is Svelte 5 with Vite. Barcode scanning uses the browser's BarcodeDetector where available and falls back to zxing-wasm, served from your own server.
- **The apps carry the server.** iOS and Android embed the same backend via [nodejs-mobile](https://github.com/nodejs-mobile/nodejs-mobile) and show the normal interface in a WebView. Without an account it serves a local library; signed in, it proxies to your instance and keeps your data for offline use.
- **Privacy by design:** catalogue lookups and covers are fetched server-side and cached, so DNB and Open Library never see your users' IP addresses.
- **Instances can be linked** for friends, reviews and lending across servers ([docs/FEDERATION.md](docs/FEDERATION.md)).

| Part | Where | What it does |
|---|---|---|
| Server | `server/src/` | API (Hono), database (`node:sqlite`), catalogue lookups, federation, push |
| Web app | `web/src/` | Svelte 5 interface, translations in `web/src/lib/locales/` |
| App host | `server/src/mobile/host.ts` | local server, proxy to the instance, offline sync, backup |
| SQLite for the apps | `native/shared/sqlite_napi.c` | `node:sqlite` replacement on the system SQLite (N-API) |
| iOS app | `native/ios/` | SwiftUI shell, native barcode scanner, tip jar |
| Android app | `native/android/` | Kotlin / Compose shell, update hint |
| Deploy | `deploy/` | upload over SSH, only from a clean `main` |
| Tests | `tests/` | API, UI, offline and layout audits (DE/EN) |

## Self-hosting

### Docker (home server, Raspberry Pi, VPS)

```bash
git clone https://github.com/sgitaize/bookshelv.git
cd bookshelv
docker compose up -d --build
```

The app listens on port 8080 and keeps everything in `./data` (the database and the covers). That folder is all you need to back up.

On first start, bookshelv writes a one-time setup token so that nobody else can claim the admin account:

```bash
cat data/setup-token.txt
```

Open the app, enter the token and create your admin account. After that you invite people from **Settings → Invite friends**. An accepted invite makes you friends with the person who invited you; everyone else on the instance can be found under **Friends** and sent a friend request. Shelves, activity, wishlists and lists are only visible to friends, and with a linked instance you can add friends there by their address (`@anna@books.example`).

You'll want HTTPS in front of it. Browsers only allow camera access over HTTPS, and the session cookie is marked `Secure`. With Caddy, for example:

```caddy
books.example.org {
    reverse_proxy localhost:8080
}
```

If you just want to try it on your LAN without HTTPS, set `BOOKSHELV_INSECURE_COOKIES: "1"` in `docker-compose.yml`. Logging in will work, scanning won't.

### Shared hosting with Node.js (Plesk, e.g. netcup)

Because the backend is a single file without dependencies, you don't need to run `npm install` on the server.

1. Build locally: `npm install && npm run build`. The result is in `dist/`.
2. Upload the contents of `dist/` to a folder on your web space, e.g. `books.example.org/app/`.
3. In Plesk, open the domain's Node.js settings and set:
   - Node.js version: 22 or newer
   - Application root: `/books.example.org/app`
   - Document root: `/books.example.org/app/public`
   - Application startup file: `server.js`
   - Then enable Node.js. There's no need to click "NPM install".
4. Enable a Let's Encrypt certificate for the domain.
5. Read the setup token from `app/data/setup-token.txt` (via SSH or FTP) and open the site.

For updates there's a small deploy script that uploads over SSH and restarts the app. It never touches `data/`:

```bash
cp .env.deploy.example .env.deploy   # host, user, target folder, SSH key – not committed
npm run deploy
```

The script refuses to deploy unless it runs on the machine named in `DEPLOY_FROM_HOST`, on a clean `main` that matches `origin/main`. Whatever is live is therefore always a commit on GitHub, and its hash ends up in `app/deployed-commit.txt`.

### Plain Node

```bash
npm install && npm run build
cd dist && node server.js            # port 3000, data in dist/data
```

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP port (ignored under Passenger) |
| `BOOKSHELV_DATA_DIR` | `./data` | Database, covers, setup token |
| `BOOKSHELV_PUBLIC_DIR` | `./public` | Built frontend |
| `BOOKSHELV_INSECURE_COOKIES` | `0` | `1` allows login over plain http (testing only) |
| `BOOKSHELV_PUSHOVER_TOKEN` | – | Pushover app token, so admins get new reports through Pushover (can also be set under Admin) |
| `BOOKSHELV_TELEGRAM_BOT_TOKEN` | – | Telegram bot token, so admins get new reports through Telegram (can also be set under Admin) |
| `BOOKSHELV_NTFY_HOSTS` | any | Comma-separated ntfy servers admins may use for report notifications, e.g. `ntfy.sh` |
| `BOOKSHELV_ALLOW_PRIVATE_HOSTS` | `0` | `1` lets the server contact instances and ntfy servers on private addresses (e.g. linking two instances in the same home network). Off by default so strangers cannot make the server probe your LAN |
| `BOOKSHELV_ANDROID_CERTS` | release key | SHA-256 fingerprints (comma-separated) for `/.well-known/assetlinks.json`, so password managers share logins with the Android app. Add the Play App Signing key once the app is on Google Play |

### Backups

Everything lives in `data/`: `bookshelv.db` and `covers/`. To get a consistent copy of the database while the app is running:

```bash
sqlite3 data/bookshelv.db ".backup data/backup.db"
```

## Development

```bash
npm install
BOOKSHELV_INSECURE_COOKIES=1 npm run dev   # API on :3000, Vite on :5173
```

`server/` holds the backend, `web/` the frontend, `deploy/` the deploy script and `docs/` the design notes. Translations are in `web/src/lib/locales/`. If you add a language, copy `en.ts` and register it in `web/src/lib/i18n.svelte.ts`. Building the apps: [native/README.md](native/README.md).

## Status & roadmap

**Live:** web · iOS 1.0 on the App Store (1.1 in review) · Android APK 1.1 · Play Store coming.

Done so far: accounts and invitations, the admin area, ISBN scanning and catalogue search, the library with copies (including e-book shops), reading progress, favourites, profiles with pictures, reviews and comments, lending with due dates, an archive for sold or given-away books, a history timeline with filters, a feed of what friends are reading, in-app notifications, a wishlist friends can see, friend requests (also across linked instances), your own covers, a top 5 on the profile, reading lists, an activity feed with each book's history, import from Goodreads, StoryGraph or any CSV with merging, export in Goodreads/StoryGraph format, reading statistics with a yearly wrap-up image you can share, a yearly reading goal, re-reads, a "what should I read next?" pick from your pile, content notes (with hidden covers for topics you want to avoid), reporting and blocking with admin notifications (web push, ntfy, Pushover or Telegram), native iOS and Android apps that work without an account (offline, with iCloud or file backup), and German/English.

Separate bookshelv instances can be linked, so reviews can be shared and books lent across instances. How that works is described in [docs/FEDERATION.md](docs/FEDERATION.md).

Next up:

1. Google Play release of the Android app.
2. bookshelv.de as the default instance for the apps.
3. Testing the native apps on more devices (camera scanner, first launch) – [#2](https://github.com/sgitaize/bookshelv/issues/2).

Ideas and bugs are welcome as [issues](https://github.com/sgitaize/bookshelv/issues).

## Data sources

Book metadata comes from the [Deutsche Nationalbibliothek](https://www.dnb.de/sru) (CC0), the [K10plus](https://wiki.k10plus.de/display/K10PLUS/SRU) union catalogue (CC0) and [Open Library](https://openlibrary.org/developers/api). Covers come from Open Library, with the DNB/MVB cover service as a fallback.

## License

[MIT](LICENSE)
