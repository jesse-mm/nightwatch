// Links to other websites. In the Pebble app this page only reaches the
// domains the watchface declares (watchface/package.json, usesPermissions), so
// ask the app to open other sites in the browser. Without `Pebble.openUrl` (a
// normal browser, an older app) links work as usual.

(() => {
  /** The address to hand to the Pebble app for a click, or null for a normal link. */
  function externalUrl(event, pageUrl) {
    const link = event.target?.closest?.('a[href]');
    if (!link) return null;
    const url = new URL(link.href, pageUrl);
    if (!/^https?:$/.test(url.protocol) || url.origin === new URL(pageUrl).origin) return null;
    return url.href;
  }

  /** @param {object} options {document, pageUrl, pebble: () => window.Pebble} */
  function install({ document, pageUrl, pebble }) {
    document.addEventListener('click', async (event) => {
      const app = pebble();
      if (event.defaultPrevented || typeof app?.openUrl !== 'function') return;
      const url = externalUrl(event, pageUrl);
      if (!url) return;
      event.preventDefault();
      try {
        await app.openUrl(url); // false: the user chose not to open it
      } catch (err) {
        console.warn('Could not open the link:', err);
      }
    });
  }

  if (typeof module === 'object') module.exports = { install };
  else install({ document, pageUrl: location.href, pebble: () => window.Pebble });
})();
