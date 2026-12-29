// The phone side (src/pkjs/index.js) in a sandbox: a fake Pebble, clock,
// localStorage and network, so tests can play the watch and the settings page.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const SOURCE = new URL('../../src/pkjs/index.js', import.meta.url);
const Catalog = require('../../src/pkjs/catalog.js');
const settingsLib = require('../../src/pkjs/settings.js');

export const manifest = {
  version: 2,
  id: 'abc123',
  iiifPrefix: 'https://iiif.micr.io/',
  webPrefix: 'https://www.rijksmuseum.nl/en/collection/',
  eras: ['pre1600', '1600s', '1700s', '1800s', '1900s'],
  licenses: [['Public domain', 'https://creativecommons.org/publicdomain/mark/1.0/']],
  screens: [[144, 168, false], [180, 180, true], [200, 228, false], [260, 260, true]],
  slack: 20,
  files: [{ pool: 'featured', file: 'featured.json', count: 5 }],
};
export const rows = {};
for (const [i, key] of ['1', '2', '3', '4', '5'].entries()) {
  rows[key] = [key, `iiif${key}`, `Painting ${key}`, 'A', '1650', `SK-A-${key}`, 2, 0, 2,
    [0.25, 0, 0.5, 1, 20, 0.2, 0, 0.6, 1, 20, 0.25, 0, 0.5, 1, 20, 0.2, 0, 0.6, 1, 20 + i * 0]];
}
const featured = { version: 2, id: 'abc123', pool: 'featured', paintings: Object.values(rows) };

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b) => (b.reduce((c, x) => crcTable[(c ^ x) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), body.length + 4);
  return out;
}
/** A PNG whose pixels depend on `seed`, so every crop gets its own id. */
function makePng(w, h, seed) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w * 3; x++) raw[y * (w * 3 + 1) + 1 + x] = (seed * 37 + x * (seed % 5 + 1) + y) & 255;
  }
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return new Uint8Array(png).buffer;
}

export function createPhone({ store = {}, now = new Date(2026, 11, 24, 12, 0), queueCap = 0 } = {}) {
  let time = now.getTime();
  let timers = [];
  let nextId = 1;
  const listeners = {};
  const phone = {
    store,
    sent: [],        // every message the watch got
    pushed: [],      // Pebble.sendConfigMessage
    requests: [],    // picture URLs
    waiting: [],     // open picture requests (hold: true)
    hold: false,     // keep picture requests open until release()
    offline: false,
    watchAway: false,
    pausedWatch: false,
    opened: null,
    permission: null, // the answer for every domain; null = an older Pebble app
  };

  const setTimeoutFake = (fn, ms) => {
    timers.push({ id: nextId, at: time + (ms || 0), fn });
    return nextId++;
  };
  const clearTimeoutFake = (id) => {
    timers = timers.filter((t) => t.id !== id);
  };
  phone.advance = (ms) => {
    const until = time + ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      timers = timers.filter((t) => t !== due);
      time = Math.max(time, due.at);
      due.fn();
    }
    time = until;
  };
  phone.setTime = (date) => {
    time = date.getTime();
  };

  class FakeDate extends Date {
    constructor(...args) {
      if (args.length) super(...args);
      else super(time);
    }
    static now() {
      return time;
    }
  }

  const localStorage = {
    getItem: (k) => (Object.hasOwn(store, k) ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v);
    },
    removeItem: (k) => {
      delete store[k];
    },
  };

  class XHR {
    open(method, url) {
      this.url = url;
    }
    overrideMimeType() {}
    abort() {}
    send() {
      const picture = this.url.startsWith(manifest.iiifPrefix);
      if (picture) phone.requests.push(this.url);
      const answer = () => {
        if (phone.offline) {
          this.onerror();
          return;
        }
        this.status = 200;
        if (picture) {
          const [, w, h] = /\/(\d+),(\d+)\/0\//.exec(this.url);
          let seed = 0;
          for (const c of this.url) seed = (seed * 31 + c.charCodeAt(0)) % 9973;
          this.response = makePng(Number(w), Number(h), seed);
        } else {
          this.responseText = JSON.stringify(this.url.endsWith('manifest.json') ? manifest : featured);
        }
        this.onload();
      };
      if (picture && phone.hold) phone.waiting.push(answer);
      else setTimeoutFake(answer, 10);
    }
  }
  phone.release = () => {
    phone.waiting.splice(0).forEach((answer) => answer());
    phone.advance(5000);
  };

  const Pebble = {
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    sendAppMessage: (message, ok, fail) => {
      if (phone.pausedWatch) return;
      setTimeoutFake(() => {
        if (phone.watchAway) {
          fail();
        } else {
          phone.sent.push(message);
          ok();
        }
      }, 5);
    },
    sendConfigMessage: (message) => phone.pushed.push(message),
    openURL: (url) => {
      phone.opened = url;
    },
    get permissions() {
      return phone.permission && { query: async () => phone.permission };
    },
  };

  phone.start = () => {
    timers = [];
    const load = (name) => (name === './config'
      ? { SETTINGS_URL: 'https://site.example', ...phone.config }
      : require(`../../src/pkjs/${name.slice(2)}.js`));
    // draft.js and permissions.js use the timers too, so they get the fake ones as well.
    const run = (url, extra) => {
      const module = { exports: {} };
      const names = ['require', 'module', 'exports', 'Pebble', 'localStorage', 'XMLHttpRequest', 'console',
        'setTimeout', 'clearTimeout', 'Date'];
      new Function(...names, readFileSync(url, 'utf8'))(extra, module, module.exports, Pebble, localStorage, XHR,
        { log: () => {} }, setTimeoutFake, clearTimeoutFake, FakeDate);
      return module.exports;
    };
    const draft = run(new URL('../../src/pkjs/draft.js', import.meta.url), load);
    const permissions = run(new URL('../../src/pkjs/permissions.js', import.meta.url), load);
    const timed = { './draft': draft, './permissions': permissions };
    run(SOURCE, (name) => timed[name] || load(name));
    listeners.ready();
  };

  phone.hello = (extra = {}) => {
    listeners.appmessage({ payload: { Hello: 1, ScreenW: 144, ScreenH: 168, RowStride: 144, IsRound: 0,
      ChunkSize: 4048, Is24h: 1, ArtId: 0, QueueCap: queueCap, ...extra } });
    phone.advance(5000);
  };
  /** A message from the settings page; returns the reply. */
  phone.page = (message) => {
    let reply;
    listeners.configmessage({ data: message, respond: (r) => {
      reply = r;
    } });
    return reply;
  };
  phone.close = (result) => listeners.webviewclosed({ response: encodeURIComponent(JSON.stringify(result)) });
  phone.configure = () => listeners.showConfiguration();
  phone.fire = (type, payload) => listeners[type]({ payload });

  phone.settings = () => settingsLib.load(JSON.parse(store['nw-settings'] || '{}'));
  phone.art = () => JSON.parse(store['nw-art'] || 'null');
  /** ArtIds of the paintings sent to the screen, in order. */
  phone.images = () => phone.sent.filter((m) => m.ImgBegin !== undefined).map((m) => m.ArtId);
  phone.clear = () => {
    phone.sent.length = phone.pushed.length = phone.requests.length = 0;
  };
  phone.status = () => phone.pushed.at(-1)?.state;
  return phone;
}

/** A phone and watch that show painting `key` (rotation off unless given). */
export function phoneWith({ key = '1', settings = {}, hello = {}, ...options } = {}) {
  const phone = createPhone(options);
  phone.store['nw-settings'] = JSON.stringify({ version: 1, rotation: 'off', ...settings });
  phone.store['nw-rows'] = JSON.stringify({ [key]: rows[key] });
  phone.start();
  phone.hello(hello);
  phone.close({ version: 1, settings: phone.settings(), artKey: key, rows: { [key]: rows[key] } });
  phone.advance(5000);
  return phone;
}

export const catalogWith = () => {
  const cat = Catalog.create(manifest);
  cat.add(featured);
  return cat;
};
