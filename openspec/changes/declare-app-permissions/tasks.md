# Tasks

## 1. Declaration and builds

- [x] 1.1 Add the two `Internet` entries to `watchface/package.json` (D1). Verify that `npm run build:watch` gives no permission warning, and that `appinfo.json` in the `.pbw` has `manifestVersion` 2 and both domains.
- [x] 1.2 Make dev builds version 1 in `watchface/wscript` (D3). Verify that a build with `NIGHTWATCH_ENV=dev` has `manifestVersion` 1 and no `usesPermissions`, and that a production build directly after it has version 2 again.
- [x] 1.3 Add a test in `watchface/test/` that compares the declared domains with `SETTINGS_URL` and `IIIF_PREFIX`, and checks the reasons and `required` (D5). Verify that it passes, and that it fails when you remove a domain or add another one.
- [x] 1.4 Check `manifestVersion` and `usesPermissions` of the built `.pbw` in `scripts/release.mjs` (D5). Verify the check against one production and one dev `.pbw`, without making a release.
- [x] 1.5 Update `docs/DEPLOY.md`: SDK 4.44 or later for store builds, the declared domain for your own copy, the version of dev builds, and how to test the permission flow. Verify that the documented commands run as written.
- [x] 1.6 Describe the permissions and the blocked state in `docs/ARCHITECTURE.md`. Add DEC-011 to `docs/DECISIONS.md`, with the limit that a new image host needs a new app. Verify both texts against the spec.
- [x] 1.7 Declare `static.cloudflareinsights.com` as optional, with a reason (D1), and update the test and the docs. Verify that `appinfo.json` of a store build contains the entry and that the release check accepts it.

## 2. Links on the settings page

- [x] 2.1 Add the click handler for external links (D4). Verify with tests that use a fake `Pebble` object: an external link calls `openUrl`, a link on the same origin does not, a page without `openUrl` keeps the normal link, and a declined or rejected call shows no error.
- [x] 2.2 Verify in a normal browser that Donate, the museum page, the license and both credits links open as before, with the mouse and the keyboard.

## 3. Integration checks

- [x] 3.1 Run `npm run lint` and `npm test`, and verify that both pass.
- [x] 3.2 Build the watchface and run it in the emulator on basalt, chalk, emery and gabbro (see AGENTS.md). Verify on each one that a painting loads and that the settings page opens and saves.
- [x] 3.3 Run a production build in one emulator with `pebble logs`. Verify that the catalog, a painting and the settings page are requested without a warning about an undeclared domain.
- [ ] 3.4 On a real phone, install 1.2.0 and then update to a store build. Verify that the watch keeps its painting before approval, that the reasons are readable, and that a new painting loads after approval. Record the phone system, the app version and the waiting time in design.md (Findings).
- [ ] 3.5 On the same phone, deny `iiif.micr.io` with a pinned painting. Verify that the painting stays pinned and is not reported as unavailable. Allow the domain again and verify that downloads continue.
- [ ] 3.6 On the same phone, deny `nightwatch.linthor.st` and open the settings page. Record in Findings what the user sees. Then allow it, and verify that every external link opens in the browser and that unsaved changes stay on the page.
- [x] 3.7 Install a dev build on the same phone and verify that the settings page loads from the computer on the local network.
- [x] 3.8 Write the note about the two permissions in `RELEASE_NOTES.md` (not in git) for the next release. Verify that it names both domains and tells existing users to allow them.
- [x] 3.9 On the same phone, verify that the question for the user metrics shows its reason, and that the settings page and Save work after "Deny".

## 4. Hint on the watch

- [x] 4.1 Add `watchface/src/pkjs/permissions.js` and connect it in `index.js` (D7). Verify with tests: allowed, no answer, one of two allowed, denied with and without a painting, a restarted watchface, a failed query, and a Pebble app without the query.
- [x] 4.2 Add `PermissionHint` and draw the hint in `watchface/src/c/main.c` (D7). Verify in the emulator on basalt, chalk, emery and gabbro, with a simulated answer: English and Dutch, the time at the top and at the bottom, hiding with the time, and the painting after "Allow".
- [x] 4.3 Describe the hint and the message key in `docs/ARCHITECTURE.md`, and add it to DEC-011. Verify both texts against the spec.
- [ ] 4.4 On a real phone and watch, verify that the hint appears after the update from 1.2.0 and goes away after "Allow", and that it stays away after "Deny". Record the time until the painting arrives in design.md (Findings).

## Workflow follow-up

- Publish the site before the `.pbw`, and record both in design.md (Rollout log).
- After archiving, add "Design and history: <archived design.md path>" under the Purpose of `openspec/specs/app-permissions/spec.md`.
