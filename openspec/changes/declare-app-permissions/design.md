# Design

## Context

See proposal.md for the motivation. These facts shape the approach. They come from the SDK 4.44 build scripts, the Pebble permission guide and the phone app source of 2026-12-22.

- SDK 4.44 writes `manifestVersion: 2` when `package.json` does not set it. `manifestVersion: 1` together with `usesPermissions` in `package.json` stops the build.

- The phone checks each request of the phone code. A blocked `XMLHttpRequest` ends in `onerror`, not in an HTTP status.

- The settings page reaches only the allowed domains, also when `Pebble.openURL` opens it. The list is fixed when the page opens. Local network addresses are never on it.

- A domain covers its subdomains. Redirects are checked too, but test requests to both domains had no redirects.

- `Pebble.openUrl` in the page asks the user and then opens the browser. It is not the same as `Pebble.openURL` in the phone code.

- The emulator only warns about undeclared domains. It does not show the approval flow.

## Goals / Non-Goals

**Goals:**

- One `package.json` for development and store builds.
- An undeclared domain is found before a release, not by users.

**Non-Goals:**

- Changes to the download code.
- Support for the old permission model in store builds.

## Decisions

### D1. Declare two separate Internet entries

`watchface/package.json` gets this block:

```json
"usesPermissions": [
  {
    "name": "Internet",
    "parameters": { "domains": ["iiif.micr.io"] },
    "reason": "To download the paintings",
    "required": true
  },
  {
    "name": "Internet",
    "parameters": { "domains": ["nightwatch.linthor.st"] },
    "reason": "To load the painting list and the settings page",
    "required": true
  },
  {
    "name": "Internet",
    "parameters": { "domains": ["static.cloudflareinsights.com"] },
    "reason": "To collect user metrics on the settings page",
    "required": false
  }
]
```

A reason covers the whole entry, so each use needs its own entry. The first two are required, because the app cannot get a new painting without either one.

The third one is optional. Cloudflare adds its Web Analytics script to the live page, and the app works without it. The script sends its data to `nightwatch.linthor.st` itself, so it needs no fourth domain.

We do not set `manifestVersion`. Version 2 is the default.

Alternatives considered:

- One entry with all domains: the user sees one vague reason.
- Turn Web Analytics off: users get one question less, but we lose the user metrics.
- Leave the metrics domain undeclared: the Pebble app still asks about it, but without a reason.
- The parent domains `micr.io` and `linthor.st`: they give more access than the app needs.
- `Internet` without domains: it asks for access to every website.
- The output of `pebble convert-manifest`: it misses `iiif.micr.io`, which is only in the catalog data. It also adds `github.com` from a code comment.

### D2. Store builds do not use version 1

`manifestVersion: 1` keeps the automatic access, but Pebble deprecated it and can stop building it. It stays available as an emergency rollback.

Alternatives considered:

- Stay on version 1 until Pebble removes it: it delays the same user prompt and adds a deadline that we do not control.

### D3. Development builds become version 1 in `wscript`

`wscript` already picks the dev or production configuration. For dev, it also changes the project information in the build environments: `manifestVersion` becomes 1 and `usesPermissions` is removed. This happens after the SDK read `package.json`, so the check for that combination does not stop the build.

The reason is the settings page. A version 2 page cannot load from `http://<your-mac>:8090`, and the `LocalNetwork` permission does not apply to settings pages.

A prototype in a scratch copy built both variants with SDK 4.44. The dev `.pbw` had version 1 and no permissions. The production `.pbw` had version 2 and both domains.

To test the permission flow on a phone, build with `npm run build:watch`.

Alternatives considered:

- A public HTTPS address for the development page: it needs an extra tool and a declared domain for each developer.
- A second `package.json` for development: the two files can become different.
- The `LocalNetwork` permission: the phone code can use it, but the settings page cannot.

### D4. One click handler for external links

The settings page gets one click handler on the document. If the click is on an `http` or `https` link to another origin and `window.Pebble.openUrl` is a function, the handler stops the normal link and calls `Pebble.openUrl` with the address.

The links keep their `href` and `target`, so they work in a normal browser. The handler also covers links that the page fills in later, such as the license and the museum page.

A `false` result means that the user declined, so the page does nothing. The handler logs a rejected call.

Alternatives considered:

- Declare the other domains: users get more prompts, and the website opens inside the settings page.
- A handler on each link: a new link is easy to forget.

### D5. A test and a release check guard the domains

A test reads `watchface/package.json`. It makes sure that the required domains are exactly the hosts of `SETTINGS_URL` in `config.production.js` and of the image prefix in the generator (`IIIF_PREFIX` in `generator/src/bundle.rs`). It also makes sure that the metrics domain is the only optional one, and that each entry has a reason.

`scripts/release.mjs` already reads `appinfo.json` from the built `.pbw`. It also makes sure that `manifestVersion` is 2 and that `usesPermissions` equals the block in `package.json`. This finds a development build and an SDK that drops the field.

Alternatives considered:

- Only the build warning of the SDK: it appears only when no permission is declared at all.

### D6. Blocked requests use the normal retries

A blocked request arrives as `network error`. The code then keeps the current painting and tries again after 2, 5, 15 and 30 minutes. Only the HTTP statuses 403, 404 and 410 mark a pinned painting as unavailable, and a blocked `XMLHttpRequest` has none of them.

D7 adds one shortcut: when the user allows both domains, the phone does not wait for the next retry.

Alternatives considered:

- A separate retry plan for blocked requests: the shortcut in D7 already covers it.

### D7. The phone reads the state, and the watch shows a hint

A new module, `watchface/src/pkjs/permissions.js`, calls `Pebble.permissions.query` for both required domains at each Hello and after a failed download. It sends `PermissionHint` 1 or 0 when the hint must change. While the hint is on, it checks again every 15 seconds.

The answer `prompt` gives a hint. The answer `denied` is a choice of the user, so it gives a hint only when there is no painting at all.

The watch draws the hint in a black box at the edge away from the time. It shows and fades together with the time, but not while the timeline peek covers part of the screen. This keeps the painting free most of the time when the user hides the time (P3). The texts are in the watch code, because the watch knows its own language.

The cost on the watch is one message key, one byte of state and two short texts.

Alternatives considered:

- A hint only after a failed download: a user who just updated still has a current painting and gets no hint until the next day.
- A notification from NightWatch: it needs the `ShowNotifications` permission itself.
- A hint for each `denied` answer: it nags a user who already chose.
- The text in the message from the phone: PebbleKit JS on iOS does not reliably know the language.

## Risks / Trade-offs

- [Users miss the prompt after the update and get no new paintings] → The release notes and the store text explain the two permissions. The Pebble app also shows its own request while the watchface runs, and the watch shows a hint (D7).

- [A user who always shows the time sees the hint until they answer] → Accepted. The box is small, and one answer removes it.

- [A new catalog uses another image host] → P8 says that a new catalog needs no new app, but a new host now does. The test in D5 finds a changed prefix in the generator, and DEC-011 records the limit.

- [The change in `wscript` depends on SDK internals] → If a new SDK breaks it, only development builds are affected. The release check covers the store build.

- [Developers do not see permission problems in development builds] → A test with a store build on a real phone is part of the tasks.

- [A phone app differs from the source that we read] → The phone tests record the system and app version in Findings.

## Migration Plan

1. Publish the settings page first. The link handler also works with 1.2.0.
2. Test a store build on a real phone, as an update from 1.2.0.
3. Release the `.pbw` with a note about the two permissions.

Rollback: remove `usesPermissions`, set `"manifestVersion": 1` and turn off the test and the release check. Then release a new version. This works as long as the SDK builds version 1.

## Findings

- 2026-12-27: Pebble has no migration guide for the permission system. We checked the guides index, the publishing pages, the blog and the SDK docs repository.

- 2026-12-27: In the phone app source of 2026-12-22, an update marks both required domains as asked. While the watchface runs, the app shows a notification with "Allow all" and "Deny all". On iOS, the app also sends these buttons to the watch. The page of the app in the Pebble app shows a "!" until the user answers. We did not test this on a phone.

- 2026-12-27: SDK 4.44, a dev build on basalt, chalk, emery and gabbro: the painting, the settings page and Save work.

- 2026-12-27: A production build on emery with empty phone storage loaded the catalog, the painting and the settings page without a permission warning. A control build without `iiif.micr.io` on gabbro gave the warning.

- 2026-12-27: The emulator of pebble-tool 5.4.0 loaded paintings in a production build, without the base64 helper. The known limit in `ARCHITECTURE.md` is possibly out of date. This change does not touch it.

- 2026-12-27: The hint in the emulator, on basalt, chalk, emery and gabbro, with a simulated `Pebble.permissions`: English at the top, Dutch at the bottom, with and without a painting. After the simulated "Allow", the hint went away and the painting loaded. The emulator has no `Pebble.permissions`, so a normal build shows no hint there.

- 2026-12-29: A dev build on a real phone loaded the catalog and the settings page from the computer on the local network. The build also contained `live-settings-sync`. The server log shows both requests, and the user reported that the test works. Setup: Android 17, Pebble app 2.2.0.5, Pebble Time 2.

- 2026-12-29: The first store build on a real phone (Android 17, Pebble app 2.2.0.5) asked for access to `static.cloudflareinsights.com`, as optional and without a reason. The live page contains the Web Analytics script of Cloudflare, which is not in the repository. The [permission guide](https://developer.repebble.com/guides/plugins/preview/) confirms that the app also asks about undeclared domains when they are first used. We declared the domain as optional, with a reason (D1).

- 2026-12-29: A store build with the optional metrics domain (test version 1.2.12, which also contains `live-settings-sync` and `packed-paintings`) on the same phone. The user reported that it works as intended. The test steps were: the permission is listed as optional with its reason, and after "Deny" the settings page and Save work and the watch shows no hint.

- 2026-12-29: The permission flow on the same phone and watch. The user reported that all steps worked: the painting and the hint before the answer, the hint gone and a new painting after "Allow all", and a pinned painting that stays, without a hint, while `iiif.micr.io` is denied. The user also denied `nightwatch.linthor.st`, but did not describe what the settings page showed. Nobody measured the waiting times. The external links are not tested on the phone yet, because the live page did not contain `links.js`.

- 2026-12-29: The new settings page with the phone code of 1.0.1, 1.1.0 and 1.2.0, in the test sandbox: Save stores the settings, the look and the painting, and Cancel changes nothing. The settings version and the catalog are the same.

## Rollout log
