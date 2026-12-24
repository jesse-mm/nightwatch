# Tasks

## 1. Prove the channel

- [ ] 1.1 Build a temporary dev app with a `configmessage` listener that echoes, open the hosted settings page on a real phone, and verify that `Pebble.sendMessage('pkjs', ...)` gets the reply and `Pebble.sendConfigMessage` reaches the page. Record the phone system and app version in design.md (Findings). If it fails, stop and revise D1.
- [ ] 1.2 On the same phone, record in Findings what the phone code sees for the back arrow, a close URL without data, and a locked phone. Verify that the results agree with D8 and D9, or update them.
- [x] 1.3 Add the `EMULATOR_LIVE` wrapper page (D11) and describe it in `docs/DEPLOY.md`. Verify that the echo works in the emulator and that a build without the flag opens the normal URL.

## 2. Draft on the phone

- [x] 2.1 Create `watchface/src/pkjs/draft.js` (ES5) with sessions, `seq`, expiry and the cache of three crops. Add `watchface/test/draft.test.js` and verify that the tests cover an old `seq`, a message after Cancel, expiry, return after expiry and cache eviction.
- [x] 2.2 Add the `configmessage` handler for `hello`, `draft`, `alive` and `cancel` (D3). Verify with tests that each message gets the documented reply and that an unknown message gets an error.
- [x] 2.3 Send draft settings and render the draft painting from a cached crop, always as a bitmap and never with `QueueShow` (D6). Verify with a test that `localStorage` is unchanged after a draft.
- [x] 2.4 Download missing draft crops one at a time, and drop outdated results (D4). Verify with a test that three quick picks cause at most two downloads and that only the last painting is sent.
- [x] 2.5 Pause rotation, retries and paintings sent ahead while a draft is active, and handle `Hello` during a draft (D6). Verify with tests for midnight, a watchface restart and a draft painting that is also stored for later.
- [x] 2.6 Restore the saved state on Cancel and on expiry (D8, D9). Verify with tests that no download runs, that unsent draft chunks are removed, and that Cancel without changes sends no bitmap.
- [x] 2.7 End the draft in `webviewclosed` and reuse its crop on Save (D7). Verify with tests that Save causes no download when the crop is cached, and that a result without a session still works.
- [x] 2.8 Push the status, with a failure report when the message queue gives up. Verify with tests for `sending`, `shown`, `unreachable` and `failed`.
- [x] 2.9 Describe the draft, the messages and the timing in `docs/ARCHITECTURE.md`, and add DEC-010 to `docs/DECISIONS.md`. Verify that the message table agrees with the code.

## 3. Settings page

- [x] 3.1 Add `site/live.js` with detection, sessions, wait times, `alive` and return from the background (D1, D4, D9). Verify with unit tests that use a fake `Pebble` object and a fake clock.
- [x] 3.2 Send a draft from every place that changes settings or the painting: controls, crop drag, shuffle, pin, Undo, reset and backup restore. Verify each one in the emulator.
- [x] 3.3 Add Cancel and the status line to the save bar (D10). Verify keyboard use, focus, small screens, and that a screen reader reports a status only when it changes.
- [x] 3.4 Add the English and Dutch texts for Cancel, the status, the hints and the live and non-live tour. Verify that both translation files have the same keys and that the page shows no missing text.
- [x] 3.5 Verify in a normal browser without `Pebble` that Save gives the same result as before and that Cancel closes without data.
- [x] 3.6 Describe live changes, Save and Cancel in `docs/SETTINGS.md`. Verify the text against the spec.

## 4. Integration checks

- [x] 4.1 Run `npm run lint` and `npm test`, and verify that both pass.
- [x] 4.2 Build the watchface and run it in the emulator on basalt, chalk, emery and gabbro (see AGENTS.md). On each one, verify a live time setting, frame, zoom and new painting, then Save, Cancel and a closed page.
- [x] 4.3 On emery or gabbro, verify that the paintings sent ahead stay the same after Cancel and get the new frame after Save.
- [ ] 4.4 On a real phone and watch, measure the time from a change to the finished painting, and test Save, Cancel, the back arrow and a lost connection. Record the results in design.md (Findings), and adjust the wait times if needed.
- [x] 4.5 Verify the new site with the released 1.2.0 watchface, and the new watchface with the old site. Save must work in both cases.

## Workflow follow-up

- Publish the site before the `.pbw`, and record both in design.md (Rollout log).
- After archiving, add "Design and history: <archived design.md path>" under the Purpose of `openspec/specs/live-settings-sync/spec.md`.
