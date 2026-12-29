# Proposal

## Why

Pebble apps now declare the permissions that they need. SDK 4.44 builds an app as `manifestVersion: 2` by default, and such an app reaches only the internet domains that it declares and the user allows.

NightWatch declares nothing. Version 1.2.0 in the store is a version 1 build and still works. The next release with SDK 4.44 loses its automatic internet access, so new paintings and the settings page stop working until the user answers a prompt that gives no reason.

## What Changes

- The watchface declares two internet domains: `iiif.micr.io` for the paintings, and `nightwatch.linthor.st` for the catalog and the settings page. Each one has a short reason and is required.

- It also declares `static.cloudflareinsights.com` as optional, with the reason that it is for user metrics. Cloudflare adds this script to the live settings page.

- **BREAKING** for existing users: the update removes the automatic internet access of the old version. Unless their Pebble app is set to never ask, users must allow both domains once.

- While the user has not answered, the watch shows a small hint: "Allow internet in the Pebble app". After the user allows both domains, a due painting loads right away.

- Links on the settings page to other websites open in the phone's browser. The page itself cannot reach undeclared domains.

- Development builds stay `manifestVersion: 1`, so a real phone can still load the settings page from a computer on the local network. Store builds are always version 2.

- The tests and the release script stop a release that does not declare the domains that it uses.

Non-goals: a message about permissions on the settings page, plugins, a `configPage` or a page bundled in the `.pbw`, and any other permission.

## Capabilities

### New Capabilities

- `app-permissions`: which permissions the app asks for, what happens until the user allows them, and how the settings page opens other websites.

### Modified Capabilities

None. `openspec/specs/` has no specs yet.

## Impact

- Watchface package: `watchface/package.json` and `watchface/wscript`. Users need a new `.pbw`.

- Settings page (`site/`): external links. There is no new text on the page.

- Phone (`watchface/src/pkjs/`): a new `permissions.js` that reads the state of the permissions.

- Watch (`watchface/src/c/`): the hint, one new message key (`PermissionHint`), one byte of state and two short texts.

- Tests and release: a new test in `watchface/test/` and a check in `scripts/release.mjs`.

- Own copies: a person who hosts their own copy must also change the declared domain.

- Docs: `DEPLOY.md`, `ARCHITECTURE.md` and `DECISIONS.md`. No setting changes, so `SETTINGS.md` stays the same.

- Related change: `live-settings-sync` is separate. The first release after 1.2.0 needs this change, whether or not it contains `live-settings-sync`.

- References: the [SDK 4.44 changelog](https://developer.repebble.com/sdk/changelogs/4.44/), the [Pebble permission guide](https://developer.repebble.com/guides/plugins/preview/) and the [phone app source](https://github.com/coredevices/mobileapp).
