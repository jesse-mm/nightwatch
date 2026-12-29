# Tasks

## 1. Measure first

- [x] 1.1 In a dev build, log the times of a newly picked painting on the phone: wait, download, render, first message and last message. Run it on a real Pebble Time 2 for five paintings, and record the numbers in design.md (Findings). Verify that the transfer is at least half of the total. If it is not, stop and discuss the change with the user.
- [x] 1.2 Record the free app memory on basalt, chalk, emery and gabbro before the change in design.md (Findings). Verify the numbers with `heap_bytes_free()` in a temporary log line.

## 2. Pack on the phone

- [x] 2.1 Add `watchface/src/pkjs/pack.js` (ES5): count, code lengths of at most 15 bits, the 32-byte table, and messages that start on a full byte (D1, D4). Verify with tests: one color, all 64 colors, very uneven counts, and a full message. Measure the average size for Featured paintings.
- [x] 2.2 Add a small unpacker in the test helpers, and verify that each screen size gives the same pixels for all palettes, dithers and frames.
- [x] 2.3 Add the five message keys at the end of `messageKeys` (D2). Verify that the numbers of the existing keys in the built `.pbw` do not change.
- [x] 2.4 Use the packed form in `sendImage`, and make `isImage` recognize it, if `Hello` reports `Packing` and the result is smaller (D3). Verify with tests: a watch with and without `Packing`, a painting that does not become smaller, a new painting that replaces a half-sent one, and a message that fails five times.
- [x] 2.5 Use the packed form in `sendAhead` (D6). Verify with tests that each message holds a multiple of 256 pixels except the last, and that `QueueKeep` still removes unsent messages.

## 3. Unpack on the watch

- [x] 3.1 Put the unpacking function in its own file, `watchface/src/c/unpack.c`, without Pebble functions (D5). Verify with a test that compiles it on the computer and compares its output with the pixels that `pack.js` packed. The test must also cover a bad table, data that is too short, and a count that is too large.
- [ ] 3.2 Unpack `ImgPacked` in `handle_image`, with the shuffle, and report `Packing` in `Hello`. Verify in the emulator that a screenshot has the same pixels as the painting that the phone rendered, and that the painting still dissolves in.
- [x] 3.3 Unpack paintings sent ahead into storage in `handle_queue` (D6). Verify on emery and gabbro that a painting sent ahead appears at the start of a new period without the phone, with the correct pixels.
- [x] 3.4 Record the free app memory on all four platforms and the unpacking time per message on a real watch in design.md (Findings). Verify that the memory cost agrees with D7, or update D7.

## 4. Docs

- [x] 4.1 Change P5 and the anti-goal in `docs/PRINCIPLES.md`, and add DEC-012 to `docs/DECISIONS.md` (D8). Verify both texts against the design.
- [x] 4.2 Update the transfer steps, the message key table and the transfer sizes in `docs/ARCHITECTURE.md`. Verify the text against the code.

## 5. Integration checks

- [x] 5.1 Run `npm run lint` and `npm test`, and verify that both pass.
- [ ] 5.2 Build the watchface and run it in the emulator on basalt, chalk, emery and gabbro (see AGENTS.md). On each one, verify the first painting, a new painting, a frame change, a live change with Cancel, and a restart of the watchface.
- [x] 5.3 On a real Pebble Time 2, repeat the measurement of task 1.1 with the same paintings. Verify that the transfer takes at most 60 % of the earlier time, and record the numbers in design.md (Findings).

## Workflow follow-up

- Record the release in design.md (Rollout log).
- After archiving, add "Design and history: <archived design.md path>" under the Purpose of `openspec/specs/painting-transfer/spec.md`.
