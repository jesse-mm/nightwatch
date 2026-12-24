# Proposal

## Why

Today the watch changes only after the user taps Save and the settings page closes. The page shows a preview, but colors look different on the real screen, so the user must save, look, and open the page again.

The Pebble phone app now lets an open settings page exchange messages with the phone code. We can use it without a server (P1).

## What Changes

- While the settings page is open, the watch shows each change: time and date settings, colors, frame, crop, zoom and a newly picked painting.

- These changes are a draft. The phone keeps the saved state until the user confirms.

- The save bar gets two buttons. **Save** keeps the draft and closes the page. **Cancel** restores the previously saved state on the watch and closes the page.

- If the page closes in another way, for example with the back arrow, the phone restores the saved state.

- A status line shows if the watch is up to date with the page.

- A restored backup is also a draft until the user saves.

- If the phone app has no live messages, the page works as it does today: nothing reaches the watch until Save. Cancel closes the page without a change.

Non-goals: a page bundled in the `.pbw`, Pebble plugins or new permissions, live changes from the watch to the page, saving without confirmation, and new watch-side code.

## Capabilities

### New Capabilities

- `live-settings-sync`: how the watch follows the open settings page, and how the user saves or cancels the changes.

### Modified Capabilities

None. `openspec/specs/` has no specs yet.

## Impact

- Phone (`watchface/src/pkjs/`): a new draft module, a `configmessage` handler, and changes to the painting, rotation and save paths in `index.js`. Users need a new `.pbw` for live changes.

- Settings page (`site/`): live messages, the Cancel button, the status line and the tour, in English and Dutch.

- Watch (`watchface/src/c/`): no change, no new message keys and no extra watch memory.

- Bluetooth and battery: each look or painting change sends one full bitmap, from 24 KB on basalt to 68 KB on gabbro.

- Rijksmuseum: the phone downloads crops for paintings that the user previews, not only for saved ones. Waiting times limit the number of requests (P7).

- Docs: `ARCHITECTURE.md`, `DECISIONS.md`, `SETTINGS.md` and `DEPLOY.md`.

- References: the [Pebble plugin guide, settings pages](https://developer.repebble.com/guides/plugins/preview/) and the [phone app source](https://github.com/coredevices/mobileapp).
