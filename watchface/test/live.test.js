// The page's side of live changes (site/live.js), with a fake phone app.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';

const require = createRequire(import.meta.url);
require('../../site/live.js');
const { create } = globalThis.NightWatchLive;

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const tick = async (ms) => {
  mock.timers.tick(ms);
  await settle();
};

/** A page with live changes; `answer` plays the phone. */
async function open(answer = () => ({ ok: true, protocol: 1 })) {
  const state = { version: 1, settings: { showTime: true, frame: 'wood', brightness: 0 }, artKey: '1', rows: {} };
  const page = { state, messages: [], statuses: [], lives: 0, listeners: {}, answer };
  page.live = create({
    pebble: {
      sendMessage: (target, m) => {
        assert.equal(target, 'pkjs');
        page.messages.push(structuredClone(m));
        return Promise.resolve(page.answer(m));
      },
      addEventListener: (type, fn) => {
        page.listeners[type] = fn;
      },
    },
    snapshot: () => state,
    onLive: () => {
      page.lives += 1;
    },
    onStatus: (s) => page.statuses.push(s),
  });
  page.set = (settings, artKey = state.artKey) => {
    Object.assign(state.settings, settings);
    state.artKey = artKey;
    page.live.changed();
  };
  page.drafts = () => page.messages.filter((m) => m.type === 'draft');
  page.push = (m) => page.listeners.message({ target: 'pkjs', data: { type: 'status', session: page.live.session, ...m } });
  await settle();
  return page;
}

describe('live changes on the page', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }));
  afterEach(() => mock.timers.reset());

  test('without the phone app, or with an older watchface, nothing is sent', async () => {
    const plain = create({ pebble: undefined, snapshot: () => ({ settings: {} }), onLive: assert.fail, onStatus: assert.fail });
    plain.changed();
    await plain.cancel();
    assert.equal(plain.isLive(), false);
    for (const reply of [{ error: 'no configmessage listener registered' }, null, { ok: true, protocol: 2 }]) {
      const page = await open(() => reply);
      page.set({ frame: 'gold' });
      await tick(20000);
      await page.live.cancel();
      assert.equal(page.lives, 0);
      assert.deepEqual(page.messages.map((m) => m.type), ['hello']);
    }
  });

  test('the phone code comes up later: changes made before it are sent', async () => {
    let up = false;
    const page = await open(() => (up ? { ok: true, protocol: 1 } : { error: 'no script' }));
    page.set({ frame: 'gold' });
    up = true;
    page.listeners.ready({ target: 'pkjs' });
    await settle();
    assert.equal(page.lives, 1);
    await tick(500);
    assert.equal(page.drafts()[0].settings.frame, 'gold');
  });

  test('waits by cost, from the last change on', async () => {
    for (const [change, art, wait] of [[{ showTime: false }, '1', 150], [{ frame: 'gold' }, '1', 500], [{}, '2', 500]]) {
      const page = await open();
      page.set(change, art);
      await tick(wait - 1);
      assert.equal(page.drafts().length, 0);
      await tick(1);
      assert.equal(page.drafts().length, 1);
    }
  });

  test('a slider in motion sends once; a small change waits for the large one', async () => {
    const page = await open();
    for (let i = 1; i <= 10; i++) {
      page.set({ brightness: i });
      await tick(400);
    }
    page.set({ showTime: false });
    await tick(499);
    assert.equal(page.drafts().length, 0);
    await tick(1);
    assert.equal(page.drafts().length, 1);
    assert.deepEqual(page.drafts()[0].settings, { showTime: false, frame: 'wood', brightness: 10 });
    assert.equal(page.drafts()[0].seq, 1);
  });

  test('no change, or a change taken back, sends nothing', async () => {
    const page = await open();
    page.live.changed();
    page.set({ frame: 'gold' });
    page.set({ frame: 'wood' });
    await tick(4000);
    assert.equal(page.drafts().length, 0);
  });

  test('nothing is sent while the painting is dragged', async () => {
    const page = await open();
    page.live.hold(true);
    page.set({ brightness: 5 });
    await tick(4000);
    assert.equal(page.drafts().length, 0);
    page.live.hold(false);
    await tick(500);
    assert.equal(page.drafts().length, 1);
  });

  test('says it is alive, and sends the draft again when asked', async () => {
    const page = await open();
    await tick(10000);
    assert.equal(page.messages.length, 1); // nothing to keep alive yet
    page.set({ frame: 'gold' });
    await tick(500);
    page.answer = (m) => ({ ok: true, needDraft: m.type === 'alive' });
    await tick(5000);
    assert.deepEqual(page.messages.slice(-2).map((m) => [m.type, m.seq]), [['alive', 1], ['draft', 1]]);
    // Also at once when the page comes back from the background.
    page.live.resume();
    await settle();
    assert.equal(page.drafts().length, 3);
  });

  test('status: only of the latest draft, only when it changes', async () => {
    const page = await open();
    page.set({ frame: 'gold' });
    await tick(500);
    page.push({ seq: 1, state: 'sending' });
    page.push({ seq: 1, state: 'shown' });
    page.push({ seq: 1, state: 'shown' });
    page.set({ frame: 'none' });
    await tick(500);
    page.push({ seq: 1, state: 'failed' });
    page.push({ seq: 2, session: 'other', state: 'failed' });
    assert.deepEqual(page.statuses, ['sending', 'shown', 'sending']);
    page.answer = () => ({ error: 'gone' });
    await tick(5000);
    assert.equal(page.statuses.at(-1), 'unreachable');
  });

  test('status: nothing without changes, syncing from the moment of a change', async () => {
    const page = await open();
    await tick(5000);
    assert.deepEqual(page.statuses, []);
    page.set({ frame: 'gold' });
    assert.deepEqual(page.statuses, ['sending']);
    page.set({ frame: 'wood' }); // back as it was before anything was sent
    assert.deepEqual(page.statuses, ['sending', '']);
    page.set({ frame: 'gold' });
    await tick(500);
    page.push({ seq: 1, state: 'shown' });
    page.set({ frame: 'none' });
    page.push({ seq: 1, state: 'sending' }); // about the earlier change
    page.push({ seq: 1, state: 'shown' });
    assert.deepEqual(page.statuses.slice(2), ['sending', 'shown', 'sending']);
  });

  test('Cancel tells the phone and waits one second at most', async () => {
    const page = await open();
    page.set({ frame: 'gold' });
    page.answer = () => new Promise(() => {});
    let closed = false;
    page.live.cancel().then(() => {
      closed = true;
    });
    await settle();
    assert.equal(page.messages.at(-1).type, 'cancel');
    await tick(999);
    assert.equal(closed, false);
    await tick(1);
    assert.equal(closed, true);
    await tick(20000);
    assert.equal(page.messages.at(-1).type, 'cancel'); // no late draft
  });
});

test('both languages have the same texts', () => {
  const keys = (lang) => Object.keys(JSON.parse(readFileSync(new URL(`../../site/translations/${lang}.json`, import.meta.url))));
  assert.deepEqual(keys('nl-NL'), keys('en-US'));
});
