// Links to other websites on the settings page (site/links.js).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

const require = createRequire(import.meta.url);
const links = require('../../site/links.js');

const PAGE = 'https://nightwatch.example/#state';
const MUSEUM = 'https://www.rijksmuseum.nl/en/support/donate';

/** Click a link on a page; returns whether the normal link was stopped. */
async function click(href, pebble) {
  let listener;
  links.install({
    document: { addEventListener: (type, fn) => { listener = fn; } },
    pageUrl: PAGE,
    pebble: () => pebble,
  });
  const event = {
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    target: { closest: () => (href === null ? null : { href }) },
  };
  await listener(event);
  return event.defaultPrevented;
}

function fakePebble(answer) {
  const opened = [];
  return { opened, openUrl: async (url) => { opened.push(url); return answer(); } };
}

describe('external links', () => {
  test('the Pebble app opens another website', async () => {
    const pebble = fakePebble(() => true);
    assert.equal(await click(MUSEUM, pebble), true);
    assert.deepEqual(pebble.opened, [MUSEUM]);
  });

  test('links on the page itself, other schemes and other clicks stay normal', async () => {
    const pebble = fakePebble(() => true);
    for (const href of ['https://nightwatch.example/#top', 'mailto:someone@example.com', null]) {
      assert.equal(await click(href, pebble), false);
    }
    assert.deepEqual(pebble.opened, []);
  });

  test('without openUrl the link stays normal', async () => {
    assert.equal(await click(MUSEUM, undefined), false);
    assert.equal(await click(MUSEUM, { sendMessage() {} }), false);
  });

  test('a declined question is no error', async (t) => {
    const warn = t.mock.method(console, 'warn', () => {});
    assert.equal(await click(MUSEUM, fakePebble(() => false)), true);
    assert.equal(warn.mock.callCount(), 0);
  });

  test('a rejected call is only logged', async (t) => {
    const warn = t.mock.method(console, 'warn', () => {});
    assert.equal(await click(MUSEUM, fakePebble(() => { throw new Error('busy'); })), true);
    assert.equal(warn.mock.callCount(), 1);
  });
});
