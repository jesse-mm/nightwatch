# Decisions

This file is the log of architecture decisions. Each entry records one
decision at the system level, why it was made and what it costs. If a change
settles a decision of this kind, add an entry in the same change.

If a decision changes, do not edit the old entry. Add a new entry, and set the
status of the old entry to `Replaced by DEC-NNN`.

## Entry format

```markdown
## DEC-NNN: <decision in a few words>

- Date: YYYY-MM-DD
- Status: Accepted | Replaced by DEC-NNN
- Links: <commit, OpenSpec change design.md, issue>

Context: <the problem and the constraints>

Decision: <what we do>

Consequences: <what this costs and what it makes possible>
```

## DEC-001: A Rust program does the work with the Rijksmuseum

- Date: 2026-10-15
- Status: Accepted
- Links: 1632535

Context: Finding paintings, checking licenses and planning crops needs many
requests and image analysis. This work is too slow for a phone.

Decision: A Rust program (`generator/`) does this work ahead of time. It
started as a server and became the catalog generator in DEC-005.

Consequences: Contributors need Rust or Docker to make a catalog.

## DEC-002: The phone sends raw bitmap bytes to the watch

- Date: 2026-10-16
- Status: Accepted
- Links: [ARCHITECTURE.md](ARCHITECTURE.md#why-raw-bitmap-bytes-on-the-watch)

Context: A Pebble app has little RAM (64 KB on basalt). A PNG decoder on the
watch needs the compressed file, the decoded bitmap and work space in memory
at the same time.

Decision: The phone decodes the PNG and sends bytes in the watch's own bitmap
layout. The only large allocation on the watch is the bitmap.

Consequences: The transfer is larger (24 KB for basalt, 46 KB for emery) and
takes a few seconds over Bluetooth. Watches with 4 KB of app storage cannot
keep the painting, so the phone caches it and sends it again on each launch.

## DEC-003: The catalog is a release artifact, not part of git

- Date: 2026-10-16
- Status: Accepted
- Links: a0fb549, [GENERATOR.md](GENERATOR.md#sharing-the-catalog-release-artifact)

Context: The catalog is generated and changes with each generator run.

Decision: `scripts/catalog.sh pack` makes an archive that is published as a
release asset. `scripts/catalog.sh fetch` gets it and checks its checksum.

Consequences: A fresh clone has no catalog. The site cannot be built in a
hosted build from the repository, so it is deployed from a local machine (see
DEC-007).

## DEC-004: The phone applies color tuning and frames

- Date: 2026-10-16
- Status: Accepted
- Links: 6ed669c

Context: Color tuning and frames are settings that each user changes. If the
generator applies them, it must make every combination ahead of time.

Decision: The generator plans only the crop. The phone tones, dithers and
frames the painting.

Consequences: A change to a look needs no new catalog. The phone and the
settings page must use the same rendering code (`render.js`, `looks.js`).

## DEC-005: No server; the phone gets crops from IIIF

- Date: 2026-10-17
- Status: Accepted
- Links: 6e91240, cfe0194, aaff963

Context: A server of our own costs money and work, and it can fail. The
Rijksmuseum's IIIF image server can cut any crop at any size.

Decision: The generator writes a catalog of static JSON files with a planned
crop per screen. The phone and the settings page ask IIIF for the crop
directly. The catalog has a Featured file and one file per era. The phone
loads only the files that it needs.

Consequences: Nothing of ours runs except a static host. The phone can pick a
new painting only while the site is reachable, or from catalog files that it
cached before. Only paintings on `iiif.micr.io` can be in the catalog.

## DEC-006: Wikidata is used only to rank Featured paintings

- Date: 2026-10-16
- Status: Accepted
- Links: 566d615

Context: The catalog stored Wikidata and Wikipedia links per painting, which
made it larger.

Decision: The generator uses Wikidata and Wikipedia page views only to rank
the Featured 365. The catalog stores no links per painting.

Consequences: The catalog is smaller. The settings page cannot link to a
painting's Wikipedia page.

## DEC-007: The site is built locally and deployed to Cloudflare with wrangler

- Date: 2026-10-19
- Status: Replaced by DEC-013
- Links: 0276422, [DEPLOY.md](DEPLOY.md#on-cloudflare)

Context: The catalog is not in git (DEC-003), and the generator takes too long
to run in a Cloudflare build.

Decision: `npm run deploy` builds `dist/` on the local machine and uploads it
as a Worker with static assets. The Worker has no code of our own.

Consequences: A deploy needs a machine with the catalog and a wrangler login.
Any other static host works too.

## DEC-008: The watch keeps the next paintings

- Date: 2026-12-01
- Status: Accepted
- Links: fdbccb6, [ARCHITECTURE.md](ARCHITECTURE.md#paintings-sent-ahead)

Context: Before this decision, the phone sent each new painting when its
period started. If the phone was away at midnight, the watch kept the old
painting. Pebble Time 2 and Round 2 have 1 MB of app storage, which can hold
more than one painting.

Decision: The phone sends up to 3 paintings for the next periods ahead of
time, each with the time when it is due. The watch writes each chunk directly
into storage and hangs the next painting itself when it is due. The phone
adopts the painting that the watch hung when it reconnects. The watch reports
its room in `QueueCap`. If the room is less than two paintings and 4 KB, the
watch reports 0 and works as before.

Consequences: Emery and gabbro get a new painting without the phone. Each
queued painting uses one bitmap of storage (45,600 B on emery, 67,600 B on
gabbro). Basalt and chalk do not have enough storage, so they still need the
phone for each new painting. The protocol has nine new message keys
(`QueueCap` to `QueueReport`), and Hello carries up to 3 more ids. The phone
keeps a copy of each queued crop (about 270 KB per painting on gabbro). The phone
downloads each crop earlier, but it still downloads one crop per painting
(P7). A pinned painting, rotation off and a painting hung from the settings
page do not use the queue.

## DEC-009: The watch shows its stored paintings again when the phone is away

- Date: 2026-12-06
- Status: Accepted
- Links: [ARCHITECTURE.md](ARCHITECTURE.md#paintings-sent-ahead), DEC-008

Context: With DEC-008, the watch drops each painting sent ahead after it shows
it. If the phone stays away for longer than the queue lasts, the watch keeps
the last painting for every period after it. The user asked for the queue to
start again at its first painting instead.

Decision: A painting that the watch shows stays in its storage slot. The watch
plans it again after the last painting that it keeps, so the stored paintings
come round in turn. Before the first painting sent ahead replaces the painting
on show, the watch copies that painting to a fourth slot, so it comes round
too. The phone sends the rotation in `QueueEvery`, and the watch
computes the next period start itself. When the phone is back, it drops the
again-planned paintings with `QueueKeep` and sends new ones.

Consequences: A watch away from the phone repeats up to 4 paintings instead of
one. There is one more message key (`QueueEvery`). `ArtQueue` grows from 40 B
to 52 B. The watch stores one more bitmap (45,600 B on emery, 67,600 B on
gabbro) and writes it once per period, when a painting sent ahead is hung.

## DEC-010: The open settings page sends drafts; only Save stores them

- Date: 2026-12-24
- Status: Accepted
- Links: OpenSpec change `live-settings-sync` (design.md),
  [ARCHITECTURE.md](ARCHITECTURE.md#live-changes-from-the-settings-page-livejs-draftjs)

Context: The watch changed only after Save, when the page was closed already.
Colors look different on the real screen, so users had to save, look and open
the page again. The Pebble phone app now lets an open settings page and the
phone code exchange messages.

Decision: The hosted page sends each change to the phone as a complete draft. The
watch shows the draft, and the phone keeps it in memory only. Save stores it
through the existing close path. Cancel, or a page that stops for 20 seconds,
puts the saved state back. We do not use a bundled `configPage`, because it
needs permissions and a new app for each page change.

Consequences: Browsing uses more Bluetooth, battery and Rijksmuseum requests than
before. Wait times, one download at a time and a small crop cache limit this
(P7). Older phone apps and watchfaces keep the old behavior. If the phone goes
away during a draft, the watch shows the draft until they connect again.

## DEC-011: The app declares its internet domains

- Date: 2026-12-27
- Status: Accepted
- Links: OpenSpec change `declare-app-permissions` (design.md),
  [ARCHITECTURE.md](ARCHITECTURE.md#permissions)

Context: SDK 4.44 builds apps as `manifestVersion` 2 by default. Such an app
reaches only the domains that it declares and the user allows. Version 1 keeps
automatic access, but Pebble deprecated it.

Decision: Store builds are version 2 and declare `iiif.micr.io` and the host of
the settings page, each with its own reason. Development builds stay version 1,
because a settings page on the local network cannot be declared. One more domain,
`static.cloudflareinsights.com`, is optional: it serves the script for the user
metrics, which Cloudflare adds to the live settings page. A test and the
release script check the declaration. While the user has not answered, the watch
shows a small hint together with the time.

Consequences: Users of 1.2.0 and older must allow both domains once. Until then,
the watch keeps its painting. A new catalog still needs no new app (P8), but a
new image host or a new address for the settings page does. The hint covers a
small part of the painting, but only until the user answers (P3). There is one
more message key (`PermissionHint`).

## DEC-012: The phone packs the pixels, the watch unpacks them

- Date: 2026-12-29
- Status: Accepted
- Links: OpenSpec change `packed-paintings` (design.md),
  [ARCHITECTURE.md](ARCHITECTURE.md#packed-pixels-packjs-unpackc)

Context: A new painting takes a few seconds to reach the watch, one Bluetooth
message at a time. PebbleOS already uses its fastest Bluetooth mode for these
messages, so only less data can help. A pixel has one of 64 colors, and a few
colors cover most of a painting.

Decision: The phone packs the pixels with one Huffman code per painting (short
codes for frequent colors). The watch unpacks each message on its own, for the
painting on show and for paintings sent ahead. The pixels, their order and the
stored bitmap stay the same. Principle P5 now permits unpacking. Image formats
such as PNG stay on the phone.

Consequences: A painting needs about 42 % of the data (six Featured paintings
per screen, default colors). The watch app uses 1.4 KB more memory, mostly for
code. The same code exists twice, in JavaScript and in C, so a test compiles the C
code and compares the pixels. There are five more message keys.

## DEC-013: The site is built locally and deployed with the Cloudflare CLI

- Date: 2026-12-29
- Status: Accepted
- Links: [Cloudflare CLI](https://developers.cloudflare.com/cf/),
  [DEPLOY.md](DEPLOY.md#on-cloudflare)

Context: DEC-007 used wrangler for the upload. `cf` is the newer Cloudflare
command-line tool, for all of Cloudflare and not only for Workers. The reasons
to build on the local machine did not change.

Decision: `npm run deploy` still builds `dist/` on the local machine, and then
runs `cf deploy ./dist`. This command uploads finished files, so the project does not
need wrangler. `cf migrate` keeps wrangler as the build tool, so we wrote
`cloudflare.config.ts` by hand. `npm run preview` uses the same small static
server as `npm run site`. The custom domain stays in the Cloudflare dashboard.

Consequences: A deploy needs a machine with the catalog and a `cf` login, which
is separate from a wrangler login. Development needs Node 22.19 or later. The
preview does not run in the Cloudflare runtime, but the site has no code there.
Any other static host works too.
