# Design

## Context

See [proposal.md](proposal.md) for the motivation and [the spec](specs/live-settings-sync/spec.md) for the behavior.

The page gets its state in the URL hash. It sends one result through `pebblejs://close#`, which the phone receives as `webviewclosed`. The phone then writes `nw-settings`, `nw-looks` and `nw-art`, and it calls `ensureArt` and `syncQueue`.

The phone app source shows these facts. They are read from source and not yet tested on a phone:

- The app adds `window.Pebble` to every page in its settings screen, on Android (`setOf("*")`) and iOS. This includes hosted pages opened with `Pebble.openURL`.
- The page calls `Pebble.sendMessage('pkjs', message)`. The phone code gets a `configmessage` event with `data` and `respond()`. It can push with `Pebble.sendConfigMessage(message)`.
- If no listener exists, the page gets `{error: 'no configmessage listener registered'}`.
- The back arrow, and a close URL without data, do not cause `webviewclosed`.

## Goals / Non-Goals

**Goals:**

- One place in the phone code decides if the watch shows the saved state or a draft.
- Save uses the current close path, so there is one save format.
- Cancel needs no network.

**Non-Goals:**

- No change to the C code or to the AppMessage keys.
- No change to the stored formats of settings, looks or backups.

## Decisions

### D1. Keep the hosted page and detect live messages

The phone keeps `showConfiguration` and `Pebble.openURL`. The page starts live mode only if `window.Pebble.sendMessage` exists and the phone answers `hello` with the protocol version. In all other cases it uses the current flow.

A bundled page would make each page fix a new app release. A `configPage` key also turns off `showConfiguration` and makes the app `manifestVersion: 2`, which needs a declared permission for each internet domain.

Alternatives considered:

- A bundled `configPage`: it needs permissions and a `.pbw` for each page change.
- A `configPage` with our URL: it also needs permissions, and older phone apps ignore the key.
- A WebSocket relay: it needs a server, which P1 forbids.

### D2. The draft lives only in phone memory

A new module, `draft.js`, holds `{session, seq, settings, artKey, rows, art}`. It has no access to `localStorage`. The saved keys do not change before Save, so a restart of the phone code returns to the saved state without extra work.

`index.js` gets one function for what the watch must show: the draft if one is active, else the saved state. `Hello`, retries and status all use it.

Alternatives considered:

- Write the draft to the normal keys and keep a backup to restore: a crash would leave the draft as the saved state.
- Store the draft under its own key: a stale draft could return days later, and large crops can fill the storage.

### D3. The page sends complete drafts

| Page message | Content | Reply or result |
|---|---|---|
| `hello` | `protocol: 1`, `session` | `{ok, protocol: 1}` |
| `draft` | `session`, `seq`, `version`, `settings`, `artKey`, `rows` | `{ok}`, then status pushes |
| `alive` | `session`, `seq` | `{ok, needDraft}` |
| `cancel` | `session` | `{ok}` |

The phone pushes `{type: 'status', session, seq, state}`. The state is `sending`, `shown`, `unreachable` or `failed`.

Each draft contains all settings, so a lost message has no lasting effect. The phone ignores a draft with an old `seq`, and any message from a session that ended with Save or Cancel. This stops a late draft from undoing a Cancel.

Settings go through `settingsLib.load`, the same as in the save path. The look on the page is final, so the phone does not apply a saved look to a draft.

Restored looks are not in the draft message, because they do not change the current painting. Save sends them, as today.

Alternatives considered:

- Send only the changed setting: smaller, but order and lost messages then matter.

### D4. Wait times depend on the cost

| Change | Page waits | Phone work |
|---|---|---|
| Time and date settings | 150 ms | One small message |
| Colors, dither, frame | 500 ms | Render and one bitmap |
| Crop, zoom, position | 500 ms | One download and one bitmap |
| Another painting | 500 ms | One download and one bitmap |

The longest wait among the open changes applies, and each new change starts the wait again. The page sends no draft while the user drags the painting.

The phone runs one download at a time and keeps only the latest waiting draft. If a download ends for an outdated draft, the phone does not send that painting. A new bitmap removes the unsent chunks of the older one, as `sendImage` does today.

### D5. The phone keeps recent draft crops in memory

The phone keeps the last three toned crops, by painting key and `cropKey`. The size is about 270 KB each on gabbro as base64. A change of color or frame, Undo, and Save then need no new download (P7).

The crop of the painting in `nw-art` is also a source. A pinned painting can use its own copy (`cropFromCopy`), but `keepPinnedCopy` runs only after Save.

### D6. A draft never uses the paintings sent ahead

`sendImage` normally sends `QueueShow` if the watch already stores the painting. The watch then drops the paintings before it. A draft always sends the bitmap instead, so Cancel leaves the stored paintings intact.

While a draft is active, `ensureArt`, `promoteDue`, `syncQueue` and the retry timer do not run for the saved state. They run once when the draft ends. The background transfer list pauses too.

If a `Hello` reports the id of the draft painting, the phone does not treat it as a painting sent ahead (`promoteShown`). The watch can hang a stored painting itself at midnight. In that case the phone updates the saved state as today, and then sends the draft again.

### D7. Save uses the current close path

Save opens `pebblejs://close#` with the same result as today, plus `session`. This result is complete. Save therefore works if the draft expired, and it works with older phone apps.

The `webviewclosed` handler ends the draft first and then stores the result. If a cached draft crop has the same painting key and `cropKey`, it becomes `nw-art` with the current period, without a download. `sendImage` sends nothing if the watch already shows that id.

### D8. Cancel sends a message and then closes the page

The page sends `cancel`, waits for the reply for at most one second, and opens the close URL without data. The phone removes the unsent draft chunks, sends the saved settings, and sends the cached `nw-art` painting. Then it runs `ensureArt`, which hangs a painting that became due.

If the reply does not come, D9 restores the saved state.

If the user changed nothing, the painting id is the same and the phone sends no bitmap. If nothing was ever saved, `ensureArt` picks a painting as on a first start.

### D9. A page that stops counts as Cancel

The page sends `alive` every 5 seconds. If the phone gets no message for 20 seconds, it ends the draft in the same way as Cancel. The session stays valid.

When the page becomes visible again, it sends `alive`. If the phone answers `needDraft`, the page sends its draft again. This also covers a restart of the phone code.

Alternatives considered:

- Keep the draft after the back arrow: an unconfirmed change would stay.
- Restore only at the next `Hello`: the watch could show the draft for hours.

### D10. Buttons and text

The save bar has Cancel (secondary) and Save (primary). The status is at the previews: it replaces the title above the large preview, and it is under the painting title in the small one. It is empty until the first change, and it shows "Syncing" from the moment of a change. Cancel is always visible, also without live mode, and asks for no confirmation. Undo stays a step back between paintings on the page.

The tour and hints have a live and a non-live text. Status changes use a polite live region for screen readers, and the region reports only a changed state.

Debug actions keep their own flow. They end an active draft first.

### D11. The emulator uses a small wrapper page

The emulator adds `Pebble` only to `configPage` and `data:` pages, not to hosted pages. With `EMULATOR_LIVE: true` in `config.dev.js`, the phone opens a small `data:` page. That page sets the state in the hash, loads our page from the dev server with a `<base>` tag, and writes it into the document.

This code runs only if the flag is set. The dev server must allow requests from other origins.

Alternatives considered:

- Test only on a phone: we cannot check all four platforms that way.

### D12. Log the decision

Add DEC-010 to `docs/DECISIONS.md`: the open page sends drafts to the phone, and only Save stores them. It has the costs from the risks below.

## Risks / Trade-offs

- [The app might not add `Pebble` to our hosted page on a real phone] → The first task tests this on Android and iOS where available. If it fails, stop and revise D1.

- [Browsing uses more Bluetooth, battery and Rijksmuseum requests] → Wait times (D4), one download at a time and the crop cache (D5).

- [A full bitmap takes a few seconds, so the watch is behind the page] → The page preview stays immediate, and the status line shows the transfer. Measure the time per platform.

- [The bitmap on the watch is overwritten in place, so a stopped transfer leaves a mix of two paintings for a moment] → A new full bitmap always follows. If the connection drops, the next `Hello` repairs it.

- [The watch can keep the draft if the phone goes away] → The phone sends the saved state at the next `Hello`.

- [With Auto hide on, the user does not see time changes until a flick] → Accepted. The watch shows exactly what the settings say, and the page preview shows the time.

- [Phone systems slow down timers in the background] → A late `alive` causes a restore and then a new draft, not a loss of changes.

- [Rendering blocks the phone code for a short time] → The wait times limit how often it runs.

## Migration Plan

1. Publish the site first. It works with installed watchfaces, because they do not answer `hello`.
2. Release the `.pbw`. Live mode starts when both parts are new.
3. To roll back, publish the old site. The new `.pbw` works with it, because the close path is the same.

There is no data migration.

## Findings

- The channel works in the emulator (SDK 4.44, pebble-tool 5.4.0) through the wrapper page. The first test on a real phone is below.

- The watch sends no `Hello` when Bluetooth returns. A restore that fails would leave the draft on the watch. The phone now asks for a `Hello` after 30 seconds, and then less often, at most five times.

- If one piece of a painting failed five times, the phone sent the rest anyway, and the watch showed a painting with a hole. The phone now stops that painting and sends it again later. This also applies outside a draft.

- Settings messages now go before the rest of a painting, so a time change does not wait for a bitmap.

- Time from a change to `shown` in the emulator, wait time included. Real Bluetooth is slower.

| Change | basalt | chalk | emery | gabbro |
|---|---|---|---|---|
| Time size | 0.5 s | 0.6 s | 0.8 s | 1.1 s |
| Frame | 1.0 s | 1.2 s | 1.3 s | 1.8 s |
| Zoom | 1.0 s | 1.5 s | 1.3 s | 2.3 s |
| New painting | 2.2 s | 2.5 s | 2.6 s | 3.2 s |
| Page closed without Save, until restored | 20 s | 22 s | 22 s | 22 s |

- The new site with the v1.2.0 watchface code, and the new watchface with the v1.2.0 site, both save as before (emulator).

- The status line is a polite live region and changes only with the state. No real screen reader was used.

- 2026-12-29: First test on a real phone and watch, with a dev build that also contained `declare-app-permissions`. The page came from the computer on the local network. The user reported that the test works. The server log shows two openings of the settings page.

- Setup of that test: Android 17, Pebble app 2.2.0.5, Pebble Time 2. The user reported these results:
  - The back arrow: the saved state came back on the watch after about 20 seconds, as in D9.
  - A locked phone with the page open: no problem.
  - Bluetooth off: the Pebble app closes the settings page. The user accepts this. We have no separate result for the watch after Bluetooth returned.
  - A new painting takes a few seconds and dissolves in. This is an estimate, not a measurement.

- Task 4.4 stays open for the measured time and for the watch after a lost connection.

- Speed of a new painting: `app_comm_set_sniff_interval` does not help. The PebbleOS source of 2026-12-26 ignores it and already uses its fastest response time for app messages. Packing can help. For eight Featured paintings on emery, deflate made the shuffled 45.6 KB bitmap 22.3 KB on average, and 12.4 KB in row order.

- 2026-12-29: The user found a new painting slow on a real watch. The page now waits 500 ms instead of 1000 ms for another painting. The table above was measured with 1000 ms. Quick browsing can cause more downloads, but still only one at a time (P7).

- 2026-12-29: In the real-phone test, the user did not notice that the page tells about live changes. The status line moved from the save bar to the two previews, with the words "Syncing" and "Synced".

## Rollout log
