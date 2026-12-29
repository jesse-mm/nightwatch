// The domains the watchface declares must be the ones it uses: the Pebble app
// asks about every other one without a reason (docs/DEPLOY.md, "Permissions").
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkPermissions } from '../../scripts/permissions.mjs';

const require = createRequire(import.meta.url);
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const declared = JSON.parse(read('watchface/package.json')).pebble.usesPermissions;

// Cloudflare adds its Web Analytics script to the live page; it isn't in site/.
const METRICS = 'static.cloudflareinsights.com';
const domains = (list) => list.flatMap((p) => p.parameters.domains).sort();

describe('usesPermissions', () => {
  test('requires exactly the domains the app loads from', () => {
    const { SETTINGS_URL } = require('../src/pkjs/config.production.js');
    const [, iiifPrefix] = /IIIF_PREFIX: &str = "([^"]+)"/.exec(read('generator/src/bundle.rs'));
    const used = [iiifPrefix, SETTINGS_URL].map((url) => new URL(url).hostname);
    // The phone asks about this address before it has a catalog.
    assert.equal(/IIIF_URL = '([^']+)'/.exec(read('watchface/src/pkjs/index.js'))[1], iiifPrefix);
    assert.deepEqual(declared.map((p) => p.name), declared.map(() => 'Internet'));
    assert.deepEqual(domains(declared.filter((p) => p.required)), used.sort());
  });

  test('has only the user metrics as an optional domain', () => {
    assert.deepEqual(domains(declared.filter((p) => !p.required)), [METRICS]);
  });

  test('gives each permission a reason and says whether it is required', () => {
    for (const permission of declared) {
      assert.ok(permission.reason);
      assert.equal(typeof permission.required, 'boolean');
    }
  });
});

describe('the release check', () => {
  test('accepts a store build', () => {
    assert.equal(checkPermissions({ manifestVersion: 2, usesPermissions: declared }, declared), null);
  });

  test('refuses a development build and missing permissions', () => {
    assert.match(checkPermissions({ manifestVersion: 1 }, declared), /manifestVersion 1/);
    assert.match(checkPermissions({}, declared), /manifestVersion undefined/);
    assert.match(checkPermissions({ manifestVersion: 2 }, declared), /differs/);
    assert.match(checkPermissions({ manifestVersion: 2, usesPermissions: declared.slice(1) }, declared), /differs/);
    assert.match(checkPermissions({ manifestVersion: 2, usesPermissions: undefined }, undefined), /differs/);
  });
});
