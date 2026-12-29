/**
 * The unsaved changes of an open settings page (the draft).
 *
 * The page sends its complete state with every change, and the watch shows it
 * (index.js). Nothing here touches localStorage: until the page is saved, the
 * saved settings and painting stay as they were, also when this code restarts.
 *
 * A draft ends with Save (`finish`), with Cancel, or when the page stops
 * telling us that it is open (`alive`): then `host.onEnd` restores the watch.
 * See docs/ARCHITECTURE.md, "Live changes from the settings page".
 */
var PROTOCOL = 1;
// The page says "alive" every 5 s; this long without a word means it is gone.
var EXPIRE_MS = 20000;
// Crops of the last paintings tried (about 270 KB each on gabbro), so a new
// color, Undo and Save need no second download.
var MAX_CROPS = 3;

/**
 * @param {object} host `onDraft(draft)`: show this on the watch;
 *   `onEnd()`: an active draft ended unsaved; `onAlive()`: the page is still there
 */
function create(host) {
  var session = null;
  var seq = 0;
  var active = null;
  var timer = null;
  var ended = []; // sessions that were saved or cancelled: anything later is too late
  var crops = []; // newest first

  function drop() {
    clearTimeout(timer);
    timer = null;
    var last = active;
    active = null;
    return last;
  }

  function stop() {
    if (drop()) {
      host.onEnd();
    }
  }

  function keepAlive() {
    clearTimeout(timer);
    // The session stays valid: the page may only have been in the background.
    timer = active ? setTimeout(stop, EXPIRE_MS) : null;
  }

  function close(id) {
    ended = [id].concat(ended).slice(0, 10);
    session = null;
    seq = 0;
  }

  /** Follow this page from now on (another page's draft ends). */
  function join(id) {
    if (session !== id) {
      stop();
      session = id;
      seq = 0;
    }
  }

  function onDraft(m) {
    if (!m.settings || typeof m.settings !== 'object' || typeof m.seq !== 'number') {
      return { ok: false, error: 'bad draft' };
    }
    if (m.seq < seq || (active && m.seq === active.seq)) {
      keepAlive();
      return { ok: true }; // older than what we have, or the same again
    }
    seq = m.seq;
    active = {
      session: session,
      seq: m.seq,
      version: m.version,
      settings: m.settings,
      artKey: typeof m.artKey === 'string' ? m.artKey : null,
      rows: m.rows && typeof m.rows === 'object' ? m.rows : {}
    };
    keepAlive();
    host.onDraft(active);
    return { ok: true };
  }

  /** Answer a message from the settings page. */
  function handle(m) {
    if (!m || typeof m !== 'object' || typeof m.session !== 'string') {
      return { ok: false, error: 'bad message' };
    }
    if (ended.indexOf(m.session) >= 0) {
      return { ok: false, error: 'session ended' };
    }
    if (m.type === 'hello') {
      if (m.protocol !== PROTOCOL) {
        return { ok: false, error: 'unknown protocol' };
      }
      join(m.session);
      return { ok: true, protocol: PROTOCOL };
    }
    if (m.type === 'draft') {
      join(m.session);
      return onDraft(m);
    }
    if (m.type === 'alive') {
      join(m.session);
      keepAlive();
      // We missed a draft, let it expire, or restarted: ask for it again.
      var need = m.seq > 0 && (!active || active.seq < m.seq);
      if (active && !need) {
        host.onAlive();
      }
      return { ok: true, needDraft: need };
    }
    if (m.type === 'cancel') {
      join(m.session);
      close(m.session);
      stop();
      return { ok: true };
    }
    return { ok: false, error: 'unknown message' };
  }

  /**
   * End the draft without restoring anything: the page was saved. Returns the
   * draft that was active, or null.
   */
  function finish(id) {
    var last = drop();
    if (typeof id === 'string') {
      close(id);
    } else if (session) {
      close(session);
    }
    return last;
  }

  function sameCrop(key, cropKey) {
    return function (c) {
      return c.meta.key === key && c.cropKey === cropKey;
    };
  }

  /** A painting's crop from memory (an art record, see index.js), or null. */
  function crop(key, cropKey) {
    var found = crops.filter(sameCrop(key, cropKey))[0];
    if (found) {
      addCrop(found);
    }
    return found || null;
  }

  function addCrop(record) {
    var same = sameCrop(record.meta.key, record.cropKey);
    crops = [record].concat(crops.filter(function (c) {
      return !same(c);
    })).slice(0, MAX_CROPS);
  }

  return {
    handle: handle,
    finish: finish,
    active: function () {
      return active;
    },
    crop: crop,
    addCrop: addCrop
  };
}

module.exports = { create: create, PROTOCOL: PROTOCOL, EXPIRE_MS: EXPIRE_MS, MAX_CROPS: MAX_CROPS };
