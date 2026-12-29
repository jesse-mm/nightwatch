# Proposal

## Why

A new painting takes a few seconds to appear on the watch. A user reported this in the first test of `live-settings-sync` on a Pebble Time 2. The largest expected part is the Bluetooth transfer: 45.6 KB in 12 messages, one after the other.

The bytes hold only 64 colors, and a few colors cover most of a painting. With simple packing, the same painting is about 42 % of its current size.

A faster Bluetooth mode is not an option. PebbleOS already uses its fastest mode for these messages.

## What Changes

- The phone packs the pixels of a painting before it sends them. The watch unpacks each message as it arrives.

- The painting on the watch is the same, pixel for pixel. It still dissolves in.

- Packing applies to the painting on show, to live changes from the settings page, and to the paintings sent ahead.

- The watch tells the phone that it can unpack. Without that, the phone sends the pixels as it does today.

- Principle P5 changes. Today it says that the phone sends bytes in the watch's own bitmap layout, and that the watch only stores the bitmap. The new text also permits the watch to unpack those bytes. The phone still does all image work.

Non-goals: image formats such as PNG on the watch, packed storage on the watch, a new order of the pixels, fewer colors, and changes to downloads or wait times.

## Capabilities

### New Capabilities

- `painting-transfer`: how a painting gets from the phone to the watch, complete and unchanged, with little Bluetooth data.

### Modified Capabilities

None. `openspec/specs/` has no specs yet.

## Impact

- Phone (`watchface/src/pkjs/`): a new packing module, and changes to `sendImage` and `sendAhead` in `index.js`.

- Watch (`watchface/src/c/main.c`): unpacking for the painting on show and for paintings sent ahead. It needs about 200 bytes of static memory and at most about 300 bytes of stack.

- Message keys (`watchface/package.json`): five new keys, added at the end.

- Bluetooth and battery: less than half of the data for each painting.

- Settings page, catalog and Rijksmuseum requests: no change.

- Docs: `PRINCIPLES.md` (P5), `ARCHITECTURE.md` and `DECISIONS.md`.

- Order: apply this change after `live-settings-sync` and `declare-app-permissions` are merged, because all three change `index.js`.

- References: the Findings of `openspec/changes/live-settings-sync/design.md` (PR #3), and the [PebbleOS source](https://github.com/coredevices/PebbleOS).
