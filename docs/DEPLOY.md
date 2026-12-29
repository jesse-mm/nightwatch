# Publishing

There is no server to run. The catalog lives next to the settings page, and
the phone loads it from there. Publishing a new catalog means two steps:
run the generator, then build the site (`npm run build:site`, which copies the
catalog in) and publish `dist/` as static files. Building the `.pbw` is only needed for the first install or
when the watchface itself changes.

## 1. Run the generator

```sh
cp .env.example .env              # set CONTACT
scripts/catalog.sh fetch          # optional: reuse the shared Featured list
docker compose run --rm generator
```

The first run takes hours (see [GENERATOR.md](GENERATOR.md)); later runs only
redo what changed. It writes the catalog folder `catalog/web/`.

## 2. Copy the catalog into the site

```sh
node scripts/bundle-catalog.mjs   # [catalog/web]
```

This copies the folder to `site/catalog/` (`manifest.json`, `featured.json`,
one file per era, `undated.json` and `search.json`, ~1.75 MB together). It's
generated and not in git. `npm run build:site` (step 4) runs it for you; run
it by hand only for `npm run dev`.

## 3. Build the watchface

Set `SETTINGS_URL` in `watchface/src/pkjs/config.production.js` to where the
settings page will live (no trailing slash; the phone opens
`SETTINGS_URL + '/#<state>'`), then build with the Pebble SDK
([developer.repebble.com](https://developer.repebble.com)):

```sh
npm run build:watch                # → watchface/build/watchface.pbw (~260 KB)
cd watchface
pebble install --phone <phone-ip>
```

The build picks its settings file: `npm run build:watch` always uses
`config.production.js`. A plain `pebble build` uses `config.dev.js` when it
exists (it's not in git, see "Testing locally") and `config.production.js`
otherwise; `NIGHTWATCH_ENV=dev` or `production` forces one. The build writes
`config.js` to load the chosen file, so don't edit that one.

**Permissions.** The Pebble app lets the watchface and its settings page reach
only the domains declared in `usesPermissions` in `watchface/package.json`:
`iiif.micr.io` (the paintings) and `nightwatch.linthor.st` (the catalog and the
settings page). If you host your own copy, change the second one to the domain
of your `SETTINGS_URL`; `npm test` compares them. A third one is optional:
`static.cloudflareinsights.com`, for the user metrics. Cloudflare adds that
script (Web Analytics) to the live page; it isn't in `site/`. If your copy
doesn't use Web Analytics, remove the entry and its test. Build for the store with SDK
4.44 or later: older SDKs don't mark the app as `manifestVersion` 2. A dev build
has the old permission model (`manifestVersion` 1), because a page on your
local network can't be declared. See
[ARCHITECTURE.md](ARCHITECTURE.md#permissions).

The catalog isn't part of the app, so a new catalog needs no new `.pbw`.

**Before uploading to the store**, build with `npm run build:watch`, never a
plain `pebble build`: with a `config.dev.js` present, that one ships your
local `SETTINGS_URL` and the debug pane. Bump `version` in
`watchface/package.json` for every upload; `npm run release` (below) does both.

**Icons.** The store asks for a large (144×144) and a small (48×48) icon:
upload `docs/images/icon/icon-144.png` and `icon-48.png`. The watch's menu
icon is `watchface/resources/images/menu-icon.png` (25×25). All of them come
from `python3 scripts/make-icon.py` (needs Pillow). If you change the design,
edit that script and run it again. It also makes an 80×80 icon (`icon-80.png`).

**Animated screenshots.** `docs/images/screenshots/<platform>/dissolve.gif`
shows three paintings that dissolve into each other, at the size that the store
asks for. `python3 scripts/store-gif.py` (needs Pillow) makes them from the
screenshots in the same folders.

### Releases

From a clean `main`, `npm run release` makes a release in one go
(`scripts/release.mjs`):

1. Reads the [conventional commits](https://www.conventionalcommits.org) since
   the last `v*` tag and picks the version: `feat` → minor, `fix`/`perf` →
   patch, `!` or `BREAKING CHANGE:` → major.
2. Adds a section to [CHANGELOG.md](../CHANGELOG.md) (features, fixes and
   performance; docs and chores are left out) and sets `version` in
   `watchface/package.json`.
3. Runs `npm run build:site` (needs `catalog/web`, see step 1) and
   `npm run build:watch`, and checks the `.pbw` carries the new version and the
   declared permissions.
4. Commits `chore(release): x.y.z`, tags `vx.y.z`, pushes, and creates the
   GitHub release with two files: `nightwatch-x.y.z.pbw` (upload it to the
   store) and `nightwatch-site-x.y.z.zip` (`dist/`, the settings page with the
   catalog, ready for any static host; the `.pbw` expects it at the
   `SETTINGS_URL` in `config.production.js`).
5. It doesn't deploy the live site. When `site/` changed since the last tag it
   reminds you to run `npm run deploy`, so the settings page matches the new
   watchface.

**Your own notes.** Write anything you want to say about the release (a
summary, thanks, upgrade tips) in `RELEASE_NOTES.md` at the repo root, as
Markdown. It goes above the generated list, in CHANGELOG.md and on the GitHub
release. The file isn't in git, and the release removes it once it's out.

```sh
npm run release -- --dry-run   # show the version and notes, change nothing
npm run release -- minor       # force major | minor | patch | 1.2.0
```

It needs the Pebble SDK and the GitHub CLI (`gh auth login`, plus
`gh auth setup-git` so `git push` can use it); it checks both before changing
anything. Publishing your own copy rather
than updating NightWatch? Give it its own `uuid` (and `displayName`) in
`watchface/package.json`, so it doesn't collide with the published app.

## 4. Host the settings page

`site/` is plain static files: `index.html`, `app.js`, `style.css`,
`render.js`, `looks.js`, `settings.js`, `catalog.js`, `links.js` and the generated
`catalog/` folder. Publish the built copy:

```sh
npm run build:site    # copies the catalog in, then site/ → dist/ minified
npm run preview       # build:site, then serves dist/ on :8091 to check it
```

`scripts/build-site.mjs` minifies our JS and CSS with esbuild, file by file:
no bundling, every file keeps its name, so `dist/` works exactly like
`site/` (you can also publish `site/` itself, just larger). Any static host
works; on GitHub Pages, publish `dist/` (it's gitignored, like the catalog).

### On Cloudflare

[`cf`](https://developers.cloudflare.com/cf/), the Cloudflare CLI, serves
`dist/` as a Worker with static assets (no code of our own). `npm ci` installs
it, and `cloudflare.config.ts` has the settings. Upload the site from your
machine rather than connecting the repository: the catalog isn't in git, and the
generator takes far too long to run in a Cloudflare build.

```sh
npx cf auth login    # once: approve the login in the browser
npm run deploy       # build:site, then uploads dist/
```

`cf` doesn't use an earlier wrangler login. To check a deploy without an upload
or a login, run `npm run build:site && npx cf deploy ./dist --dry-run`.

The Worker is called `nightwatch`; change `name` in `cloudflare.config.ts` for
another one. The first deploy creates the Worker, which is then live at
`https://nightwatch.<your-subdomain>.workers.dev`. To serve it from a subdomain
of your own, add it under the Worker's **Settings → Domains & Routes → Custom
domain** (the domain's DNS must be on Cloudflare; the record and certificate are
set up for you). A deploy leaves that domain as it is. Then set `SETTINGS_URL`
to that address (step 3). The site is far within the free plan's limits (25 MiB
per file, 20,000 files).

The page loads `catalog/manifest.json` from next to itself (and other catalog
files only when it needs them) and pictures straight from the Rijksmuseum's
IIIF server, so it needs nothing else. The phone loads its catalog files from
the same place (`SETTINGS_URL/catalog/`), so keep the site up: without it the
phone keeps showing its current painting but can't pick a new one, apart
from catalog files it cached before.

### Updating the catalog

Run the generator, `npm run build:site`, and publish `dist/` again (on
Cloudflare, `npm run deploy` does both). The phone sees the
new manifest `id` the next time it fetches a new painting, drops the catalog
files it cached and loads the new ones. Phone webviews may block plain HTTP,
so use HTTPS for the published page.

### Testing locally

```sh
npm run dev                # both of these:
npm run site               #   serves site/ on :8090 (npx serve)
npm run emulator-images    #   only for the emulator, on :8092 (see below)
```

Copy `watchface/src/pkjs/config.production.js` to `config.dev.js` next to it
(not in git), set `SETTINGS_URL` to `http://<your-mac>:8090` there, then
`pebble build` and install. That's all a real phone needs.

To test the permission questions, install a store build (`npm run build:watch`)
on a real phone: a dev build doesn't ask, and the emulator only logs a warning
for an undeclared domain. To see what users of an older version get, install
1.2.0 first and then the new build.

The emulator's PebbleKit JS can't download binary data, so it can't fetch the
PNG crops itself. `scripts/emulator-images.mjs` fetches them from the IIIF
server and hands them over as base64 text; add
`DEV_BASE64_URL: 'http://<your-mac>:8092/base64?url='` to `config.dev.js`.
With `DEV_GONE=<iiif id>` it answers 404 for that image, to try what happens
when the Rijksmuseum drops a pinned painting.

**Live changes in the emulator.** The emulator gives the message channel only to
`data:` pages, not to hosted pages. Add `EMULATOR_LIVE: true` to
`config.dev.js`, and the phone side opens a small `data:` page that loads the
settings page from `SETTINGS_URL`. `npm run site` allows this (`-C`, CORS). A
real phone does not need the flag.

**Debug pane.** With `DEBUG: true` in `config.dev.js`, the app opens the
settings page with `?debug=true` (you can also add it by hand in a browser).
The pane shows what the phone stores (and how big it is), the catalog version
on the phone and on the site, and the current painting, and has actions the
phone runs when the page closes: pin *The Milkmaid*, new painting now, re-send
the image to the watch, clear the catalog cache, reset the phone's storage, plus
clearing the page's own storage and copying the debug info.

## Settings reference (.env)

Read by the generator. `docker-compose.yml` passes on `RUST_LOG`,
`REQUESTS_PER_SECOND`, `CONTACT`, `REFRESH_DAYS`, `SAFE_CROP_PX`,
`PD_FALLBACK_YEAR`, `POOL_MAX_PAGES` and `SOURCE_SIZE`, and mounts `DATA_DIR`;
`CATALOG_URL` is for `scripts/catalog.sh`.

| Variable | Default | Meaning |
|---|---|---|
| `DATA_DIR` | ./data | The generator's working directory (`catalog.sqlite` + master images) |
| `CATALOG_URL` | (empty) | Release asset for `scripts/catalog.sh fetch` |
| `REQUESTS_PER_SECOND` | 1 | Pace of all outside requests |
| `REFRESH_DAYS` | 1 | Re-check metadata/pools older than this; 1 makes every run fresh, while a run resumed the same day continues |
| `CONTACT` | (empty) | Your email or URL for the User-Agent; needed for Wikipedia pageviews |
| `FEATURED_PATH` | ./catalog/featured.json | The Featured list (the Docker image uses `/catalog/featured.json`) |
| `BUNDLE_DIR` | ./catalog/web | Where to write the catalog folder (the Docker image uses `/catalog/web`) |
| `EXPORT_PATH` | (none) | Also write `paintings.jsonl` here |
| `SAFE_CROP_PX` | 20 | Max pixels trimmed by a plain center crop before smart crop takes over |
| `PD_FALLBACK_YEAR` | 1850 | Accept records without license info only if made by this year; 0 = never |
| `POOL_MAX_PAGES` | 80 | Search pages crawled per pool |
| `RIJKS_SEARCH_URL` | paintings with images | Change to widen/narrow the collection |
| `SOURCE_SIZE` | 1200 | Longest side of the master image |
| `RUST_LOG` | info | Log level (`debug` for more) |
