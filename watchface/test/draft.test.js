// Live changes from the settings page: the draft itself (src/pkjs/draft.js),
// and what the phone does with it (src/pkjs/index.js).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import { phoneWith, rows } from './helpers/phone.js';

const require = createRequire(import.meta.url);
const drafts = require('../src/pkjs/draft.js');

function host() {
  const calls = { drafts: [], ends: 0, alive: 0 };
  const draft = drafts.create({
    onDraft: (d) => calls.drafts.push(d.seq),
    onEnd: () => {
      calls.ends += 1;
    },
    onAlive: () => {
      calls.alive += 1;
    },
  });
  return { draft, calls };
}
const message = (seq, extra) => ({ type: 'draft', session: 's', seq, version: 1, settings: {}, ...extra });

describe('draft', () => {
  test('replies as documented', () => {
    const { draft } = host();
    assert.deepEqual(draft.handle({ type: 'hello', protocol: 1, session: 's' }), { ok: true, protocol: 1 });
    assert.deepEqual(draft.handle(message(1)), { ok: true });
    assert.deepEqual(draft.handle({ type: 'alive', session: 's', seq: 1 }), { ok: true, needDraft: false });
    assert.deepEqual(draft.handle({ type: 'cancel', session: 's' }), { ok: true });
    assert.equal(draft.handle({ type: 'hello', protocol: 2, session: 't' }).ok, false);
    for (const bad of [null, 'x', {}, { type: 'other', session: 't' }, { type: 'draft', session: 't', seq: 1 }]) {
      const reply = draft.handle(bad);
      assert.equal(reply.ok, false);
      assert.ok(reply.error);
    }
  });

  test('ignores an older draft and the same one again', () => {
    const { draft, calls } = host();
    draft.handle(message(2));
    draft.handle(message(1));
    draft.handle(message(2));
    assert.deepEqual(calls.drafts, [2]);
  });

  test('ignores a draft after Cancel and after Save', () => {
    const { draft, calls } = host();
    draft.handle(message(1));
    draft.handle({ type: 'cancel', session: 's' });
    assert.equal(calls.ends, 1);
    assert.equal(draft.handle(message(2)).ok, false);
    draft.handle(message(1, { session: 't' }));
    assert.equal(draft.finish('t').seq, 1);
    assert.equal(draft.handle(message(2, { session: 't' })).ok, false);
    assert.equal(draft.active(), null);
    assert.equal(calls.ends, 1);
  });

  test('expires without a word from the page, which can come back', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const { draft, calls } = host();
      draft.handle(message(1));
      mock.timers.tick(15000);
      draft.handle({ type: 'alive', session: 's', seq: 1 });
      mock.timers.tick(15000);
      assert.equal(calls.ends, 0);
      mock.timers.tick(5000);
      assert.equal(calls.ends, 1);
      assert.equal(draft.active(), null);
      assert.deepEqual(draft.handle({ type: 'alive', session: 's', seq: 1 }), { ok: true, needDraft: true });
      draft.handle(message(1));
      assert.deepEqual(calls.drafts, [1, 1]);
    } finally {
      mock.timers.reset();
    }
  });

  test('keeps the last three crops', () => {
    const { draft } = host();
    const add = (key) => draft.addCrop({ meta: { key }, cropKey: 'c' });
    ['1', '2', '3'].forEach(add);
    assert.ok(draft.crop('1', 'c')); // used again: now the newest
    add('4');
    assert.equal(draft.crop('2', 'c'), null);
    assert.ok(draft.crop('1', 'c'));
    assert.equal(draft.crop('1', 'other'), null);
  });
});

/** Open the settings page of `phone`; `change` sends a draft like the page does. */
function openPage(phone, session = 'page') {
  phone.clear();
  phone.page({ type: 'hello', protocol: 1, session });
  const page = { session, seq: 0, settings: phone.settings(), artKey: phone.art()?.meta.key ?? null };
  page.change = (settings, artKey = page.artKey) => {
    Object.assign(page.settings, settings);
    page.artKey = artKey;
    page.seq += 1;
    return page.send();
  };
  page.send = () => phone.page({ type: 'draft', session, seq: page.seq, version: 1, settings: { ...page.settings },
    artKey: page.artKey, rows: rows[page.artKey] ? { [page.artKey]: rows[page.artKey] } : {} });
  page.alive = () => phone.page({ type: 'alive', session, seq: page.seq });
  page.cancel = () => phone.page({ type: 'cancel', session });
  page.save = (extra) => phone.close({ version: 1, session, settings: page.settings, artKey: page.artKey,
    rows: { [page.artKey]: rows[page.artKey] }, ...extra });
  return page;
}
const snapshot = (phone) => JSON.stringify([phone.store['nw-settings'], phone.store['nw-looks'],
  phone.store['nw-art'], phone.store['nw-queue'], phone.store['nw-rows']]);
const last = (list) => list[list.length - 1];

describe('live changes on the phone', () => {
  test('a time setting is one small message, a frame one bitmap, nothing is stored', () => {
    const phone = phoneWith();
    const saved = snapshot(phone);
    const page = openPage(phone);
    page.change({ timeSize: 'l' });
    phone.advance(1000);
    assert.equal(phone.sent.length, 1);
    assert.equal(phone.sent[0].TimeSize, 2);
    assert.equal(phone.status(), 'shown');
    phone.clear();
    page.change({ frame: 'gold' });
    assert.equal(phone.status(), 'sending');
    phone.advance(1000);
    assert.equal(phone.images().length, 1);
    assert.equal(phone.status(), 'shown');
    assert.deepEqual(phone.requests, []);
    assert.equal(snapshot(phone), saved);
  });

  test('settings overtake a painting on its way', () => {
    const phone = phoneWith();
    const page = openPage(phone);
    page.change({ palette: 'sun' });
    phone.advance(6);
    page.change({ timeSize: 'm' });
    phone.advance(1000);
    const at = phone.sent.findIndex((m) => m.TimeSize === 1);
    assert.ok(at >= 0 && at < phone.sent.findLastIndex((m) => m.ImgEnd));
  });

  test('quick picks: one download at a time, only the last painting is sent', () => {
    const phone = phoneWith();
    const page = openPage(phone);
    phone.hold = true;
    page.change({}, '2');
    phone.advance(100);
    page.change({}, '3');
    page.change({}, '4');
    phone.advance(100);
    assert.equal(phone.requests.length, 1);
    assert.equal(phone.status(), 'sending');
    phone.hold = false;
    phone.release();
    assert.equal(phone.requests.length, 2);
    assert.match(phone.requests[1], /iiif4/);
    assert.equal(phone.images().length, 1);
    assert.equal(phone.status(), 'shown');
  });

  test('Cancel restores settings and painting without internet', () => {
    const phone = phoneWith();
    const before = last(phone.images());
    const saved = snapshot(phone);
    const page = openPage(phone);
    page.change({ timeSize: 'l' }, '2');
    phone.advance(5000);
    phone.clear();
    phone.offline = true;
    page.cancel();
    phone.advance(5000);
    assert.deepEqual(phone.images(), [before]);
    assert.equal(phone.sent.find((m) => m.TimeSize !== undefined).TimeSize, 0);
    assert.deepEqual(phone.requests, []);
    assert.equal(snapshot(phone), saved);
  });

  test('Cancel during a transfer drops the rest of it', () => {
    const phone = phoneWith();
    const before = last(phone.images());
    const page = openPage(phone);
    page.change({ frame: 'gold' });
    phone.advance(12);
    page.cancel();
    phone.advance(5000);
    assert.equal(last(phone.images()), before);
    assert.equal(phone.sent.filter((m) => m.ImgEnd).length, 1);
  });

  test('Cancel during a download restores right away, the painting never comes', () => {
    const phone = phoneWith();
    const before = last(phone.images());
    const page = openPage(phone);
    page.change({}, '2');
    phone.advance(5000);
    phone.clear();
    phone.hold = true;
    page.change({}, '3');
    phone.advance(100);
    page.cancel();
    phone.advance(1000);
    assert.deepEqual(phone.images(), [before]);
    phone.release();
    assert.deepEqual(phone.images(), [before]);
    assert.equal(phone.art().meta.key, '1');
  });

  test('Cancel without changes sends nothing', () => {
    const phone = phoneWith();
    const page = openPage(phone);
    page.cancel();
    phone.advance(5000);
    assert.deepEqual(phone.sent, []);
    const again = openPage(phone, 'second');
    again.change({ frame: 'gold' });
    phone.advance(5000);
    again.change({ frame: phone.settings().frame });
    phone.advance(5000);
    phone.clear();
    again.cancel();
    phone.advance(5000);
    assert.deepEqual(phone.sent, []);
  });

  test('a page that stops counts as Cancel, and can come back', () => {
    const phone = phoneWith();
    const before = last(phone.images());
    const page = openPage(phone);
    page.change({ frame: 'gold' });
    phone.advance(10000);
    const drafted = last(phone.images());
    page.alive();
    phone.advance(25000);
    assert.equal(last(phone.images()), before);
    assert.equal(page.alive().needDraft, true);
    page.send();
    phone.advance(5000);
    assert.equal(last(phone.images()), drafted);
  });

  test('Save keeps the draft without another download or transfer', () => {
    const phone = phoneWith();
    const page = openPage(phone);
    page.change({ frame: 'gold' }, '2');
    phone.advance(5000);
    phone.clear();
    page.save({ saveLook: true });
    phone.advance(5000);
    assert.deepEqual(phone.requests, []);
    assert.deepEqual(phone.images(), []);
    assert.equal(phone.art().meta.key, '2');
    assert.equal(phone.art().period, 'off');
    assert.equal(phone.settings().frame, 'gold');
    assert.equal(JSON.parse(phone.store['nw-looks']).looks['2'].frame, 'gold');
    // Nothing left to expire.
    phone.advance(60000);
    assert.deepEqual(phone.images(), []);
  });

  test('Save while the painting is still downloading', () => {
    const phone = phoneWith();
    const page = openPage(phone);
    phone.hold = true;
    page.change({}, '2');
    phone.advance(100);
    page.save();
    phone.advance(100);
    phone.hold = false;
    phone.release();
    assert.equal(phone.requests.length, 1);
    assert.equal(phone.art().meta.key, '2');
    assert.equal(phone.images().length, 1);
  });

  test('Save of another zoom while its crop is still downloading', () => {
    const phone = phoneWith();
    const page = openPage(phone);
    phone.hold = true;
    page.change({ zoom: 150 });
    phone.advance(100);
    page.save({ artKey: null });
    phone.hold = false;
    phone.release();
    assert.equal(phone.requests.length, 1);
    assert.match(phone.art().cropKey, /150/);
    assert.equal(phone.images().length, 1);
  });

  test('Save after the draft expired, and from a page without live messages', () => {
    for (const session of ['page', undefined]) {
      const phone = phoneWith();
      const page = openPage(phone);
      if (session) page.change({ frame: 'gold' });
      phone.advance(30000);
      page.save({ session, settings: { ...page.settings, frame: 'gallery' }, artKey: null });
      phone.advance(5000);
      assert.equal(phone.settings().frame, 'gallery');
      assert.equal(phone.sent.filter((m) => m.ImgEnd).length, session ? 3 : 1);
    }
  });

  test('a painting that cannot be loaded is reported; the watch keeps its own', () => {
    const phone = phoneWith();
    const page = openPage(phone);
    phone.offline = true;
    page.change({}, '2');
    phone.advance(5000);
    assert.equal(phone.status(), 'failed');
    assert.deepEqual(phone.images(), []);
    assert.equal(phone.requests.length, 1);
  });

  test('the permission hint works during a draft, and "Allow" loads its painting', async () => {
    const settle = () => new Promise((resolve) => { setImmediate(resolve); });
    const phone = phoneWith();
    const page = openPage(phone);
    phone.permission = 'prompt';
    phone.offline = true;
    page.change({ frame: 'gold' }, '2');
    phone.advance(1000);
    assert.equal(phone.status(), 'failed');
    phone.hello();
    await settle();
    phone.advance(1000);
    assert.deepEqual(phone.sent.filter((m) => 'PermissionHint' in m), [{ PermissionHint: 1 }]);
    const saved = snapshot(phone);
    phone.permission = 'granted';
    phone.offline = false;
    for (let i = 0; i < 4; i++) {
      page.alive();
      phone.advance(5000);
      await settle();
    }
    assert.equal(last(phone.sent.filter((m) => 'PermissionHint' in m)).PermissionHint, 0);
    assert.equal(phone.status(), 'shown');
    assert.equal(phone.images().length, 1);
    assert.equal(snapshot(phone), saved);
  });

  test('watch away: reported, sent again when it is back', () => {
    const phone = phoneWith();
    const page = openPage(phone);
    phone.watchAway = true;
    page.change({ frame: 'gold', timeSize: 'l' });
    phone.advance(15000);
    assert.equal(phone.status(), 'unreachable');
    phone.watchAway = false;
    page.alive();
    phone.advance(5000);
    assert.equal(phone.status(), 'shown');
    assert.equal(phone.images().length, 1);
  });

  test('watch away during the restore: the phone asks for a Hello later', () => {
    const phone = phoneWith();
    const before = last(phone.images());
    const page = openPage(phone);
    page.change({ frame: 'gold' });
    phone.advance(5000);
    phone.watchAway = true;
    page.cancel();
    phone.advance(20000);
    phone.watchAway = false;
    phone.clear();
    phone.advance(60000);
    assert.ok(phone.sent.some((m) => m.PhoneReady));
    phone.hello();
    assert.equal(last(phone.images()), before);
  });

  test('the watchface restarts during a draft: it gets the draft again', () => {
    const phone = phoneWith();
    const page = openPage(phone);
    page.change({ frame: 'gold' });
    phone.advance(5000);
    const drafted = last(phone.images());
    phone.clear();
    phone.hello();
    assert.deepEqual(phone.images(), [drafted]);
    assert.equal(phone.settings().frame, 'wood');
  });

  test('the phone code restarts during a draft: saved state, then the draft again', () => {
    const phone = phoneWith();
    const before = last(phone.images());
    const page = openPage(phone);
    page.change({ frame: 'gold' });
    phone.advance(5000);
    phone.start();
    phone.hello();
    assert.equal(last(phone.images()), before);
    assert.equal(page.alive().needDraft, true);
  });
});

describe('live changes and paintings sent ahead', () => {
  const daily = { rotation: 'daily', selection: 'featured' };
  /** A phone whose watch stores what is sent ahead. */
  function withQueue() {
    const phone = phoneWith({ settings: daily, queueCap: 2 });
    let kept = [];
    let seen = 0;
    phone.settleQueue = () => {
      for (let i = 0; i < 20; i++) {
        phone.advance(5000);
        const fresh = phone.sent.slice(seen).filter((m) => m.QueueEnd);
        seen = phone.sent.length;
        if (!fresh.length) return;
        for (const m of fresh) {
          kept = [...kept, m.ArtId];
          phone.fire('appmessage', { QueueReport: 1, ArtId: m.ArtId, QueueIds: pack(kept) });
        }
      }
    };
    phone.kept = () => kept;
    phone.resetSeen = () => {
      phone.clear();
      seen = 0;
    };
    phone.settleQueue();
    return phone;
  }
  const pack = (ids) => ids.flatMap((id) => [id & 255, (id >>> 8) & 255, (id >>> 16) & 255, (id >>> 24) & 255]);
  const ahead = (phone) => phone.sent.filter((m) => m.QueueBegin || m.QueueKeep || m.QueueShow);

  test('they stay as they are until Save', () => {
    const phone = withQueue();
    assert.equal(phone.kept().length, 2);
    const page = openPage(phone);
    phone.resetSeen();
    page.change({ frame: 'gold' });
    phone.advance(5000);
    assert.deepEqual(ahead(phone), []);
    page.cancel();
    phone.advance(5000);
    assert.deepEqual(ahead(phone), []);
    const second = openPage(phone, 'second');
    second.change({ frame: 'gold' });
    phone.advance(5000);
    second.save({ artKey: null });
    phone.advance(5000);
    assert.ok(phone.sent.some((m) => m.QueueBegin));
  });

  test('trying a painting that the watch keeps for later sends its bitmap', () => {
    const phone = withQueue();
    const entry = JSON.parse(phone.store['nw-queue'])[0];
    const page = openPage(phone);
    phone.resetSeen();
    page.change({}, entry.meta.key);
    phone.advance(5000);
    assert.equal(phone.images().length, 1);
    assert.deepEqual(ahead(phone), []);
    // The same id as the one stored: a restart must not hang it for good.
    phone.hello({ ArtId: phone.images()[0], QueueIds: pack(phone.kept()) });
    assert.equal(phone.art().meta.key, '1');
  });

  test('midnight: the new painting waits for the draft, Cancel hangs it', () => {
    const phone = withQueue();
    const entry = JSON.parse(phone.store['nw-queue'])[0];
    const page = openPage(phone);
    page.change({ frame: 'gold' });
    phone.advance(5000);
    phone.setTime(new Date(2026, 11, 25, 0, 1));
    page.alive();
    phone.resetSeen();
    phone.hello({ Hello: 2, ArtId: 12345, QueueIds: pack(phone.kept()) });
    assert.equal(phone.art().meta.key, '1');
    assert.equal(phone.sent.some((m) => m.QueueShow), false);
    page.cancel();
    phone.advance(5000);
    assert.equal(phone.art().meta.key, entry.meta.key);
    assert.ok(phone.sent.some((m) => m.QueueShow === entry.id));
  });

  test('the watch hangs a stored painting itself: saved, the draft comes back', () => {
    const phone = withQueue();
    const entry = JSON.parse(phone.store['nw-queue'])[0];
    const page = openPage(phone);
    page.change({ frame: 'gold' });
    phone.advance(5000);
    const drafted = last(phone.images());
    phone.setTime(new Date(2026, 11, 25, 0, 1));
    page.alive();
    phone.resetSeen();
    phone.hello({ Hello: 2, ArtId: entry.id, QueueIds: pack(phone.kept().slice(1)) });
    assert.equal(phone.art().meta.key, entry.meta.key);
    assert.deepEqual(phone.images(), [drafted]);
  });
});
