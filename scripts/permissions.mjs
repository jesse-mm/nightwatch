// What the store build must tell the Pebble app about its permissions
// (docs/DEPLOY.md, "Permissions"). Used by release.mjs, before publishing.
import { isDeepStrictEqual } from 'node:util';

/**
 * @param {object} appinfo appinfo.json from the built .pbw
 * @param {object[]} declared usesPermissions in watchface/package.json
 * @returns {string|null} what is wrong, or null
 */
export function checkPermissions(appinfo, declared) {
  if (appinfo.manifestVersion !== 2) {
    return `the build has manifestVersion ${appinfo.manifestVersion}, expected 2 (SDK 4.44 or later, production config)`;
  }
  if (!declared?.length || !isDeepStrictEqual(appinfo.usesPermissions, declared)) {
    return 'usesPermissions in the build differs from watchface/package.json';
  }
  return null;
}
