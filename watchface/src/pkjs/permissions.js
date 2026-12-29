/**
 * Has the user allowed the domains we need (usesPermissions in package.json)?
 * If not, the watch shows a hint. The Pebble app asks the question itself; this
 * only looks at the answer. Older Pebble apps can't tell: no hint there.
 */
var POLL_MS = 15000;

/**
 * @param {object} o
 * @param {object} o.pebble the PebbleKit JS `Pebble` object
 * @param {string[]} o.urls an address on each domain we need
 * @param {function} o.hasPainting whether there is a painting to show
 * @param {function} o.onHint called with true or false when the hint changes
 * @param {function} o.onGranted called when the user allowed everything after a hint
 */
function create(o) {
  var hint = false;
  var timer = null;
  var checking = false;

  function setHint(on) {
    if (on !== hint) {
      hint = on;
      o.onHint(on);
    }
  }

  /** Look again soon, as long as the hint is on. */
  function poll() {
    if (hint && !timer) {
      timer = setTimeout(function () {
        timer = null;
        check();
      }, POLL_MS);
    }
  }

  function decide(states) {
    var granted = states.every(function (s) { return s === 'granted'; });
    var undecided = states.indexOf('prompt') >= 0;
    var wasOn = hint;
    // Someone who chose "Deny" isn't reminded, unless the watch would stay empty.
    setHint(!granted && (undecided || !o.hasPainting()));
    poll();
    if (wasOn && granted) {
      o.onGranted();
    }
  }

  function check() {
    var api = o.pebble.permissions;
    if (checking || !api || typeof api.query !== 'function') {
      return;
    }
    checking = true;
    var states = [];
    var failed = false;
    var finish = function () {
      checking = false;
      if (!failed) {
        decide(states);
      } else {
        poll();
      }
    };
    var next = function () {
      if (failed || states.length === o.urls.length) {
        finish();
        return;
      }
      var host = o.urls[states.length].replace(/^https?:\/\//, '').split(/[/:]/)[0];
      api.query('Internet/' + host).then(function (state) {
        states.push(state);
        next();
      }, function (e) {
        console.log('Could not check the permissions: ' + e);
        failed = true;
        next();
      });
    };
    next();
  }

  return {
    check: check,
    /** The watchface restarted: it shows no hint until we say so. */
    restarted: function () {
      hint = false;
    }
  };
}

module.exports = { create: create, POLL_MS: POLL_MS };
