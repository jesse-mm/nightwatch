// Packing a painting for the trip to the watch (src/pkjs/pack.js), unpacking it
// there (src/c/unpack.c, compiled here), and when the phone uses it.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createPhone, phoneWith, rows } from './helpers/phone.js';
import { unpack } from './helpers/unpack.js';

const require = createRequire(import.meta.url);
const { pack } = require('../src/pkjs/pack.js');
const render = require('../src/pkjs/render.js');
const scatter = require('../src/pkjs/scatter.js');

const ROOM = 4048;
const SCREENS = [[144, 168, false], [180, 180, true], [200, 228, false], [260, 260, true]];

/** A picture with a dark ground, a lighter figure and some noise. */
function picture(w, h) {
  const rgb = new Uint8Array(w * h * 3);
  let seed = 7;
  for (let i = 0; i < w * h; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const x = (i % w) / w - 0.5;
    const y = Math.floor(i / w) / h - 0.5;
    const light = 40 + 170 * Math.max(0, 1 - 4 * (x * x + y * y)) + ((seed >> 16) % 25);
    rgb.set([light, light * 0.8, light * 0.6], i * 3);
  }
  return rgb;
}
const pixels = (n, color) => Uint8Array.from({ length: n }, (_, i) => 0xC0 | color(i));
const uneven = () => {
  // Counts that grow like Fibonacci numbers give the longest codes.
  const list = [];
  for (let color = 0, a = 1, b = 1; color < 22; color++, [a, b] = [b, a + b]) {
    for (let i = 0; i < a; i++) list.push(0xC0 | color);
  }
  return Uint8Array.from(list);
};

let dir;
let program;
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'nw-unpack-'));
  program = join(dir, 'unpack');
  const path = (p) => fileURLToPath(new URL(p, import.meta.url));
  const cc = spawnSync('cc', ['-std=c11', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', '-o', program,
    path('./helpers/unpack.c'), path('../src/c/unpack.c')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, `needs a C compiler (cc): ${cc.stderr || cc.error}`);
});
after(() => rmSync(dir, { recursive: true, force: true }));

function onWatch(table, pieces) {
  const input = [Buffer.from(table)];
  for (const { count, data } of pieces) {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(count, 0);
    head.writeUInt32LE(data.length, 4);
    input.push(head, Buffer.from(data));
  }
  const run = spawnSync(program, { input: Buffer.concat(input), maxBuffer: 1 << 24 });
  return { status: run.status, pixels: new Uint8Array(run.stdout) };
}

describe('packing', () => {
  test('every screen, palette, dither and frame arrives unchanged', () => {
    for (const [w, h, round] of SCREENS) {
      const rgb = picture(w, h);
      for (const palette of ['defined', 'sun', 'room', 'backlight']) {
        for (const dither of ['atkinson', 'checker', 'none']) {
          for (const frame of ['none', 'gold', 'wood', 'gallery']) {
            const bytes = render.compose(rgb, w, h, { w, h, stride: w, round, fit: 'cover', frame, palette, dither,
              brightness: 0, contrast: 0 });
            const packed = pack(scatter.shuffle(bytes), ROOM, 1);
            const what = [w, palette, dither, frame].join(' ');
            assert.ok(packed, what);
            const back = unpack(packed.table, packed.pieces);
            assert.ok(Buffer.from(scatter.shuffle(bytes)).equals(Buffer.from(back)), what);
          }
        }
      }
    }
  });

  test('the watch unpacks the same pixels', () => {
    const cases = {
      'one color': pixels(5000, () => 12),
      'all colors, uneven': pixels(60000, (i) => (i % 3 ? 5 : i % 64)),
      'very uneven': uneven(),
      ...Object.fromEntries(SCREENS.map(([w, h, round]) => [`${w}x${h}`, scatter.shuffle(render.compose(picture(w, h), w, h,
        { w, h, stride: w, round, fit: 'cover', frame: 'gold', palette: 'defined', dither: 'atkinson', brightness: 0,
          contrast: 0 }))])),
    };
    for (const [name, bytes] of Object.entries(cases)) {
      for (const step of [1, 256]) {
        const packed = pack(bytes, ROOM, step);
        assert.ok(packed, name);
        const watch = onWatch(packed.table, packed.pieces);
        assert.equal(watch.status, 0, name);
        assert.ok(Buffer.from(bytes).equals(Buffer.from(watch.pixels)), name);
      }
    }
  });

  test('messages are full, in order and readable alone', () => {
    const bytes = pixels(67600, (i) => (i * 7919) % 41 % 23);
    for (const step of [1, 256]) {
      const { table, pieces } = pack(bytes, ROOM, step);
      let next = 0;
      for (const piece of pieces) {
        assert.equal(piece.offset, next);
        assert.ok(piece.data.length <= ROOM);
        next += piece.count;
        const last = next === bytes.length;
        assert.ok(last || piece.count % step === 0);
        assert.ok(last || step > 1 || piece.data.length === ROOM);
        assert.deepEqual([...onWatch(table, [piece]).pixels], [...bytes.slice(piece.offset, next)]);
      }
      assert.equal(next, bytes.length);
    }
  });

  test('no packing when it does not help or a pixel is not opaque', () => {
    assert.equal(pack(pixels(40, (i) => i), ROOM, 1), null);
    assert.equal(pack(new Uint8Array(5000), ROOM, 1), null);
  });

  test('the watch refuses damaged tables and messages', () => {
    const { table, pieces: [piece] } = pack(pixels(3000, (i) => i % 7), ROOM, 1);
    assert.equal(onWatch(table, [piece]).status, 0);
    assert.equal(onWatch(table.map(() => 0x11), [piece]).status, 2); // too many codes
    assert.equal(onWatch(table.map(() => 0), [piece]).status, 2); // no codes
    assert.equal(onWatch([0x02, ...table.slice(1).map(() => 0)], [piece]).status, 2); // codes missing
    assert.equal(onWatch(table, [{ ...piece, data: piece.data.slice(0, -1) }]).status, 3);
    assert.equal(onWatch(table, [{ ...piece, data: [...piece.data, 0] }]).status, 3);
    assert.equal(onWatch(table, [{ ...piece, count: piece.count + 100 }]).status, 3);
  });
});

/** The painting in the messages from `from` on, back in screen order. */
function received(sent) {
  const begin = sent.findLastIndex((m) => m.ImgBegin);
  const list = sent.slice(begin + 1).filter((m) => m.ImgPacked);
  const stream = unpack(sent[begin].PackCodes, list.map((m) => ({ count: m.PackCount, data: m.ImgPacked })));
  const at = scatter.create(stream.length);
  const out = new Uint8Array(stream.length);
  stream.forEach((b, k) => {
    out[at(k)] = b;
  });
  return out;
}
const fnv = (bytes) => bytes.reduce((h, b) => Math.imul(h ^ b, 0x01000193), 0x811c9dc5) | 0;

describe('the phone sends packed paintings', () => {
  test('only to a watch that can unpack', () => {
    const plain = phoneWith();
    assert.ok(plain.sent.some((m) => m.ImgChunk));
    assert.ok(!plain.sent.some((m) => m.ImgPacked || m.PackCodes));

    const phone = phoneWith({ hello: { Packing: 1 } });
    assert.ok(!phone.sent.some((m) => m.ImgChunk));
    const begin = phone.sent.findLast((m) => m.ImgBegin);
    assert.equal(fnv(received(phone.sent)), begin.ArtId);
  });

  test('a newer painting replaces a half-sent one', () => {
    const phone = phoneWith({ hello: { Packing: 1 } });
    phone.clear();
    phone.pausedWatch = true;
    const pick = (key) => phone.close({ version: 1, settings: phone.settings(), artKey: key, rows: { [key]: rows[key] } });
    pick('2');
    phone.advance(5000);
    phone.pausedWatch = false;
    phone.start();
    phone.hello({ Packing: 1 });
    pick('3');
    phone.advance(5000);
    assert.equal(phone.art().meta.key, '3');
    assert.equal(fnv(received(phone.sent)), phone.sent.findLast((m) => m.ImgBegin).ArtId);
  });

  test('a message that fails five times stops the rest of the painting', () => {
    const phone = phoneWith({ hello: { Packing: 1 } });
    phone.clear();
    phone.watchAway = true;
    phone.close({ version: 1, settings: phone.settings(), artKey: '2', rows: { 2: rows[2] } });
    phone.advance(20000);
    phone.watchAway = false;
    phone.advance(5000);
    assert.ok(!phone.sent.some((m) => m.ImgPacked || m.ImgEnd));
  });

  test('paintings sent ahead come in whole storage pieces', () => {
    const phone = createPhone({ queueCap: 3 });
    phone.store['nw-settings'] = JSON.stringify({ version: 1, rotation: 'daily', selection: 'featured' });
    phone.start();
    phone.hello({ Packing: 1 });
    phone.advance(60000);
    const begins = phone.sent.filter((m) => m.QueueBegin);
    assert.ok(begins.length > 0);
    assert.ok(!phone.sent.some((m) => m.QueueChunk));
    for (const begin of begins) {
      const i = phone.sent.indexOf(begin);
      const end = phone.sent.findIndex((m, j) => j > i && m.QueueEnd);
      const list = phone.sent.slice(i + 1, end).filter((m) => m.QueuePacked);
      list.slice(0, -1).forEach((m) => assert.equal(m.PackCount % 256, 0));
      const bytes = unpack(begin.PackCodes, list.map((m) => ({ count: m.PackCount, data: m.QueuePacked })));
      assert.equal(bytes.length, 144 * 168);
      assert.equal(fnv(bytes), begin.ArtId);
    }
  });

  test('a painting ahead that is no longer wanted stops', () => {
    const phone = createPhone({ queueCap: 3 });
    phone.store['nw-settings'] = JSON.stringify({ version: 1, rotation: 'daily', selection: 'featured' });
    phone.start();
    const settings = phone.settings();
    phone.fire('appmessage', { Hello: 1, ScreenW: 144, ScreenH: 168, RowStride: 144, IsRound: 0, ChunkSize: 1024,
      Is24h: 1, ArtId: 0, QueueCap: 3, Packing: 1 });
    for (let i = 0; i < 20000 && !phone.sent.some((m) => m.QueueBegin); i++) phone.advance(1);
    assert.ok(phone.sent.some((m) => m.QueueBegin));
    phone.clear();
    phone.close({ version: 1, settings: { ...settings, rotation: 'off' }, artKey: phone.art().meta.key, rows: {} });
    phone.advance(60000);
    assert.ok(phone.sent.filter((m) => m.QueuePacked).length <= 1); // one was on its way
    assert.ok(!phone.sent.some((m) => m.QueueEnd));
  });
});
