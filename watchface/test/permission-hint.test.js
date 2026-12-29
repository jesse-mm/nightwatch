// When the watch shows the hint about missing permissions (permissions.js).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

const require = createRequire(import.meta.url);
const permissions = require('../src/pkjs/permissions.js');

const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function setup(t, { states, painting = true, api = true }) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const phone = { states, asked: [], hints: [], granted: 0, painting };
  const query = async (name) => {
    phone.asked.push(name);
    if (phone.broken) throw new Error('no answer');
    return phone.states[name];
  };
  phone.access = permissions.create({
    pebble: api ? { permissions: { query } } : {},
    urls: ['https://images.example/', 'http://site.example:8090'],
    hasPainting: () => phone.painting,
    onHint: (on) => phone.hints.push(on),
    onGranted: () => { phone.granted += 1; },
  });
  phone.check = async () => { phone.access.check(); await settle(); };
  phone.wait = async () => { t.mock.timers.tick(permissions.POLL_MS); await settle(); };
  return phone;
}
const both = (images, site) => ({ 'Internet/images.example': images, 'Internet/site.example': site });

describe('permission hint', () => {
  test('no hint when everything is allowed', async (t) => {
    const phone = setup(t, { states: both('granted', 'granted') });
    await phone.check();
    assert.deepEqual(phone.asked, ['Internet/images.example', 'Internet/site.example']);
    assert.deepEqual(phone.hints, []);
    assert.equal(phone.granted, 0);
  });

  test('no hint on a Pebble app that cannot tell', async (t) => {
    const phone = setup(t, { states: {}, api: false });
    await phone.check();
    assert.deepEqual(phone.hints, []);
  });

  test('stays until both domains are allowed, then loads right away', async (t) => {
    const phone = setup(t, { states: both('prompt', 'prompt') });
    await phone.check();
    assert.deepEqual(phone.hints, [true]);
    phone.states = both('granted', 'prompt');
    await phone.wait();
    assert.deepEqual(phone.hints, [true]);
    phone.states = both('granted', 'granted');
    await phone.wait();
    assert.deepEqual(phone.hints, [true, false]);
    assert.equal(phone.granted, 1);
    const asked = phone.asked.length;
    await phone.wait();
    assert.equal(phone.asked.length, asked, 'no more checks');
  });

  test('"Deny" ends the hint and the checks', async (t) => {
    const phone = setup(t, { states: both('prompt', 'granted') });
    await phone.check();
    phone.states = both('denied', 'granted');
    await phone.wait();
    assert.deepEqual(phone.hints, [true, false]);
    assert.equal(phone.granted, 0);
    const asked = phone.asked.length;
    await phone.wait();
    assert.equal(phone.asked.length, asked);
  });

  test('a denied domain gives a hint when there is no painting', async (t) => {
    const phone = setup(t, { states: both('denied', 'denied'), painting: false });
    await phone.check();
    assert.deepEqual(phone.hints, [true]);
  });

  test('a restarted watchface gets the hint again', async (t) => {
    const phone = setup(t, { states: both('prompt', 'prompt') });
    await phone.check();
    phone.access.restarted();
    await phone.check();
    assert.deepEqual(phone.hints, [true, true]);
  });

  test('a failed check changes nothing and is tried again', async (t) => {
    t.mock.method(console, 'log', () => {});
    const phone = setup(t, { states: both('prompt', 'prompt') });
    await phone.check();
    phone.broken = true;
    await phone.wait();
    assert.deepEqual(phone.hints, [true]);
    phone.broken = false;
    phone.states = both('granted', 'granted');
    await phone.wait();
    assert.deepEqual(phone.hints, [true, false]);
    assert.equal(phone.granted, 1);
  });
});
