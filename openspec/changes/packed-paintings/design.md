# Design

## Context

See [proposal.md](proposal.md) for the motivation and [the spec](specs/painting-transfer/spec.md) for the behavior.

`sendImage` shuffles the bitmap (`scatter.js`) and sends it in pieces of `ChunkSize` bytes (4048). The watch puts each byte in its place (`handle_image`). `sendAhead` sends paintings for later in normal order, in multiples of 256 bytes. The watch writes them directly to storage (`handle_queue`).

Each byte is one pixel. Its top two bits are always 1, so a pixel has one of 64 colors.

We packed six Featured paintings per platform with one Huffman code per painting (short codes for frequent colors). They had the default colors, Atkinson dither and no frame. The code table is not in these sizes.

| | basalt | chalk | emery | gabbro |
|---|---|---|---|---|
| Bitmap | 24.2 KB | 32.4 KB | 45.6 KB | 67.6 KB |
| Packed, average | 9.9 KB | 13.6 KB | 19.0 KB | 28.5 KB |
| Packed, largest | 10.7 KB | 14.3 KB | 20.3 KB | 30.1 KB |
| Messages with pixels | 6 → 3 | 9 → 4 | 12 → 5 | 17 → 8 |

## Goals / Non-Goals

**Goals:**

- Each message can be unpacked on its own.
- The watch needs no second bitmap and no heap memory.
- One unpacking function serves both kinds of transfer.

**Non-Goals:**

- The smallest possible size.
- A change to `ArtId`, to the storage layout on the watch, or to stored data on the phone.

## Decisions

### D1. One Huffman code per painting

The phone counts the colors, makes a Huffman code and packs each pixel. The code is canonical, which means that the code lengths alone describe it. The watch gets 64 lengths of 4 bits each, 32 bytes in total.

No code is longer than 15 bits. If a painting needs longer codes, the phone halves the counts (rounded up) and makes the code again.

The order of the pixels does not affect the size, so the dissolve stays.

Alternatives considered:

- 6 bits per pixel: simple, but the result is 75 % of the bitmap instead of about 42 %.
- Deflate on the shuffled pixels: about the same size, but it needs a much larger decoder and a window in memory.
- Deflate in row order: 12.4 KB on emery in another sample of eight paintings, but the painting then fills from the top. The dissolve would need a second bitmap, and basalt has only 64 KB of memory for the app.
- One fixed code for all paintings: no table to send, but it does not fit all paintings and color settings.

### D2. New message keys

| Key | Direction | Meaning |
|---|---|---|
| `Packing` | watch → phone, in `Hello` | 1 = the watch can unpack |
| `PackCodes` | phone → watch, with `ImgBegin` or `QueueBegin` | the 32 bytes with code lengths |
| `PackCount` | phone → watch, with a packed piece | the number of pixels in this message |
| `ImgPacked` | phone → watch, with `ImgOffset` | packed pixels of the painting on show |
| `QueuePacked` | phone → watch, with `ImgOffset` | packed pixels of a painting sent ahead |

`ImgOffset` keeps its meaning: the index of the first pixel. `ImgPacked` replaces `ImgChunk`, and `QueuePacked` replaces `QueueChunk`. `PackCount` tells the watch where the last code ends.

The keys go at the end of `messageKeys`, so the numbers of the existing keys do not change.

### D3. The watch reports that it can unpack

The phone and watch code are in the same `.pbw`, but the two sides can differ for a moment during an update. `Hello` therefore reports `Packing`, in the same way as `QueueCap`. Without it, the phone uses the current messages.

The code for the current messages stays. It is small, and it is also the path for a painting that does not become smaller.

Alternatives considered:

- Remove the current messages: less code, but an update could leave the watch without a painting until the next `Hello`.

### D4. Each message starts on a full byte

The phone fills a message with whole codes until the next code does not fit in `ChunkSize`. It then fills the last byte with zeros. The watch can unpack a message without the earlier ones, so a message that is sent again does no harm.

`CHUNK_SIZE` leaves 48 bytes free in each message. The packed pixels, `PackCount` and `ImgOffset` need 30 bytes for headers and numbers. `PackCodes` goes only in the small begin message.

### D5. The watch checks everything that it unpacks

The watch rejects a table that is not a valid code. It rejects a message if the offset plus the count is larger than the painting, or if the data ends before the last pixel.

Today `handle_image` uses the highest received byte to decide if a painting is complete. For packed messages, the watch also requires that each message starts at or before that point. A missing message then leaves the painting incomplete.

The watch checks the length of the data before it writes a pixel. It does this in a first pass over the message, so a damaged message changes nothing.

### D6. Paintings sent ahead are unpacked before storage

A packed message for later holds a multiple of 256 pixels, except the last one. The watch unpacks 256 pixels at a time into a buffer on the stack and writes them to storage. The stored format does not change, so `queue_show` and the repeat of stored paintings do not change.

Alternatives considered:

- Store the packed form: more paintings fit, but storage is not the limit, and it changes all code that reads a stored painting.

### D7. Cost on the watch

| Where | Cost |
|---|---|
| Static memory | About 200 bytes: 64 symbols, 15 counts and 15 first codes for each length |
| Stack | About 300 bytes for the storage buffer, only for paintings sent ahead |
| Time | About 3.4 bits per pixel, read bit by bit, twice (D5) |

Code size is part of the memory of an app. The total cost is 1.4 KB, mostly code (see Findings).

### D8. Change principle P5 and log the decision

P5 gets this text: "The phone decodes, tones, dithers and frames the painting, and it sends pixels in the order and the colors of the watch's own bitmap. The watch unpacks the pixels, stores the bitmap and draws the time."

The anti-goal "Decoding images on the watch" stays. It is about image formats such as PNG and JPEG, which need tables, a window and color conversion. The text gets that explanation.

Add DEC-012 to `docs/DECISIONS.md` with the numbers above.

## Risks / Trade-offs

- [The transfer might not be the largest part of the wait] → Task 1.1 measures the parts on a real watch first. If the transfer is less than half of the time, stop and discuss the change with the user.

- [The phone and watch code can disagree about the code] → A test compiles the C function on the computer and unpacks what the JavaScript packed.

- [Unpacking could block the watch] → Measure the time per message on basalt, the platform with the least memory. The emulator does not show real speed, so also measure on a real watch.

- [Other color settings can give larger data] → The phone sends the bitmap if packing does not make it smaller. The test covers all palettes, dithers and frames.

- [More code uses memory on basalt] → Record the free memory before and after (D7).

- [Packing takes time on the phone] → Measure it. It is one pass over the pixels.

## Migration Plan

1. Release a new `.pbw`. The site does not change.
2. To roll back, release a `.pbw` without packing. Stored paintings and settings have the same format in both versions.

There is no data migration.

## Findings

- 2026-12-29: The user asked to test this change together with `live-settings-sync` and `declare-app-permissions`. The code therefore exists before the measurement of task 1.1. A temporary build sends every second painting packed and the others as before, so one test gives both numbers. The decision of task 1.1 still applies.

- Free app memory in the emulator, with the same log line in both versions:

| | basalt | chalk | emery | gabbro |
|---|---|---|---|---|
| Before | 25,640 B | 17,504 B | 69,576 B | 47,648 B |
| After | 24,240 B | 16,104 B | not logged | 46,248 B |

The size of the built app grew by 1,396 bytes on all four, emery included.

- Emulator, all four platforms: the watch compared the fingerprint (`ArtId`) of every finished painting with its own pixels. All were correct, packed and plain.

- Emulator, emery and gabbro: with a phone that did not answer, the watch showed the stored painting at midnight, with correct pixels.

- Packing takes the phone code about 5 to 20 ms longer per painting in the emulator. Real phones can differ.

- 2026-12-29: Real Pebble Time 2 (Android 17, Pebble app 2.2.0.5), one session, 13 plain and 12 packed transfers of different paintings and frames. Medians in ms, measured on the phone. Download, render and total are from seven newly picked paintings per form.

| | Plain | Packed |
|---|---|---|
| Pixel data | 45,600 B | 18,268 B |
| Download | 441 | 413 |
| Render | 60 | 65 |
| Shuffle and pack | 5 | 5 |
| Transfer | 1,274 (1,189 to 2,616) | 622 (461 to 2,098) |
| Total after the wait | 1,776 | 1,120 |

The page waits 500 ms before this. A new painting then takes about 2.3 s plain and 1.6 s packed.

The plain transfer is 72 % of the total after the wait, and 56 % with the wait. This is more than half, so the change goes on (task 1.1). The packed transfer takes 49 % of the plain time (task 5.3: at most 60 %).

- In the same session, all 25 paintings had the correct pixels. The watch worked 69 to 93 ms per packed painting, at most 25 ms per message. Plain paintings took 26 to 32 ms, at most 3 ms per message.

- 2026-12-29: The user confirmed on the Pebble Time 2 that a packed painting still dissolves in.

- Emulator, basalt, chalk, emery and gabbro, with the final code: the first painting, a new painting, a frame change, Cancel and a restart of the watchface.

## Rollout log
