// Live changes: while the page is open, every change goes to the phone as a
// draft and the watch shows it. Save keeps it, Cancel (or leaving the page)
// puts the saved state back. The phone's side is watchface/src/pkjs/draft.js;
// docs/ARCHITECTURE.md, "Live changes from the settings page", has the messages.
//
// Needs a phone app that gives the page `Pebble.sendMessage`, and a watchface
// that answers "hello". Without them nothing here runs, and changes reach the
// watch on Save only.

(() => {
  const PROTOCOL = 1;
  // How long a change rests before it is sent, by what it costs.
  const WAIT = { text: 150, look: 500, art: 500 };
  const ALIVE_MS = 5000;
  const REPLY_MS = 8000;
  const CANCEL_MS = 1000;
  // Changes that need a new bitmap; the others are one small message.
  const LOOK_KEYS = ['fit', 'frame', 'palette', 'dither', 'brightness', 'contrast', 'zoom', 'focusX', 'focusY'];

  /** What changed between two drafts: 'art', 'look', 'text' or null. */
  function changeKind(from, to) {
    if (from.artKey !== to.artKey) return 'art';
    const keys = Object.keys(to.settings).filter((k) => to.settings[k] !== from.settings[k]);
    if (!keys.length) return null;
    return keys.some((k) => LOOK_KEYS.includes(k)) ? 'look' : 'text';
  }

  /**
   * @param {object} options
   * @param {object} [options.pebble] the phone app's `window.Pebble`
   * @param {function} options.snapshot the page's state: {version, settings, artKey, rows}
   * @param {function} options.onLive called once when live changes work
   * @param {function} options.onStatus 'sending' | 'shown' | 'unreachable' | 'failed',
   *   or '' when there is nothing to tell
   */
  function create({ pebble, snapshot, onLive, onStatus }) {
    const session = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    let live = false;
    let done = false;
    let held = false;
    let seq = 0;
    let timer = null;
    let aliveTimer = null;
    let status = ''; // what the page shows
    let phoneStatus = ''; // the last we know from the phone
    let pending = false; // a change that isn't sent yet
    const take = () => {
      const { settings, ...rest } = snapshot();
      return { ...rest, settings: { ...settings } };
    };
    let sent = take();

    /** Send to the phone; null when it doesn't answer. */
    function send(message, timeout = REPLY_MS) {
      let giveUp;
      return Promise.race([
        Promise.resolve().then(() => pebble.sendMessage('pkjs', { ...message, session })).catch(() => null),
        new Promise((resolve) => {
          giveUp = setTimeout(() => resolve(null), timeout);
        }),
      ]).finally(() => clearTimeout(giveUp));
    }

    function setStatus(next) {
      phoneStatus = next;
      showStatus();
    }

    function showStatus() {
      const next = pending ? 'sending' : phoneStatus;
      if (done || next === status) return;
      status = next;
      onStatus(next);
    }

    async function hello() {
      if (live || done) return;
      const reply = await send({ type: 'hello', protocol: PROTOCOL });
      if (live || done || !reply?.ok || reply.protocol !== PROTOCOL) return;
      live = true;
      onLive();
      aliveTimer = setInterval(alive, ALIVE_MS);
      changed(); // whatever changed before the phone answered
    }

    async function post() {
      const mine = seq;
      const reply = await send({ type: 'draft', seq, ...sent });
      if (!reply?.ok && mine === seq) setStatus('unreachable');
    }

    function flush() {
      timer = null;
      if (done || held) return;
      const next = take();
      if (!changeKind(sent, next)) {
        pending = false;
        showStatus();
        return;
      }
      sent = next;
      seq += 1;
      pending = false;
      setStatus('sending');
      post();
    }

    async function alive() {
      if (done || !seq) return;
      const mine = seq;
      const reply = await send({ type: 'alive', seq });
      if (done || mine !== seq) return;
      if (!reply?.ok) setStatus('unreachable');
      else if (reply.needDraft) {
        setStatus('sending');
        post();
      }
    }

    /** Call after any change; works out what changed and how long to wait. */
    function changed() {
      if (!live || done) return;
      clearTimeout(timer);
      timer = null;
      const kind = changeKind(sent, take());
      pending = Boolean(kind);
      showStatus();
      if (kind && !held) timer = setTimeout(flush, WAIT[kind]);
    }

    /** Send nothing while the reader drags the painting. */
    function hold(on) {
      held = on;
      changed();
    }

    function stop() {
      done = true;
      clearTimeout(timer);
      clearInterval(aliveTimer);
    }

    /** Back to the saved state; resolves when the phone knows, or after 1 s. */
    async function cancel() {
      const tell = live;
      stop();
      if (tell) await send({ type: 'cancel' }, CANCEL_MS);
    }

    if (typeof pebble?.sendMessage === 'function') {
      pebble.addEventListener?.('message', (e) => {
        const m = e.data;
        if (m?.type === 'status' && m.session === session && m.seq === seq) setStatus(m.state);
      });
      // The phone code may come up after the page does.
      pebble.addEventListener?.('ready', (e) => {
        if (e.target === 'pkjs') hello();
      });
      hello();
    }

    return { session, changed, hold, cancel, stop, resume: alive, isLive: () => live };
  }

  globalThis.NightWatchLive = { create, changeKind, WAIT };
})();
