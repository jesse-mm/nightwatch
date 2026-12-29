/**
 * Packs a painting's pixels for the trip to the watch: a pixel is one of 64
 * colors and a few of them cover most of a painting, so frequent colors get a
 * short code (canonical Huffman). The watch unpacks it in src/c/unpack.c.
 */
var COLORS = 64;
var MAX_BITS = 15;
// The top two bits of a pixel (opaque) are always set, so they don't travel.
var OPAQUE = 0xC0;

/** Code length per color (0 = not used), at most MAX_BITS, for these counts. */
function codeLengths(counts) {
  for (;;) {
    var lengths = tree(counts);
    if (Math.max.apply(null, lengths) <= MAX_BITS) {
      return lengths;
    }
    // Too uneven: flatten the counts a little and try again.
    counts = counts.map(function (c) {
      return Math.ceil(c / 2);
    });
  }
}

function tree(counts) {
  var lengths = [];
  var nodes = [];
  counts.forEach(function (count, color) {
    lengths.push(0);
    if (count) {
      nodes.push({ count: count, colors: [color] });
    }
  });
  if (nodes.length === 1) {
    lengths[nodes[0].colors[0]] = 1;
  }
  while (nodes.length > 1) {
    nodes.sort(function (a, b) {
      return a.count - b.count || a.colors[0] - b.colors[0];
    });
    var colors = nodes[0].colors.concat(nodes[1].colors);
    colors.forEach(function (color) {
      lengths[color] += 1;
    });
    nodes.splice(0, 2, { count: nodes[0].count + nodes[1].count, colors: colors });
  }
  return lengths;
}

/** The canonical codes for these lengths: shorter first, then by color. */
function codesFor(lengths) {
  var codes = [];
  var code = 0;
  for (var bits = 1; bits <= MAX_BITS; bits++) {
    for (var color = 0; color < COLORS; color++) {
      if (lengths[color] === bits) {
        codes[color] = code++;
      }
    }
    code <<= 1;
  }
  return codes;
}

/**
 * @param {Uint8Array} bytes the pixels in the order they travel
 * @param {number} room the most bytes of packed pixels one message can hold
 * @param {number} step every message but the last holds a multiple of this many pixels
 * @returns {{table: number[], pieces: {offset: number, count: number, data: number[]}[]}|null}
 *   the 64 code lengths (4 bits each, low half first) and the messages, each
 *   readable without the others; null if packing doesn't make it smaller
 */
function pack(bytes, room, step) {
  var counts = [];
  var i;
  for (i = 0; i < COLORS; i++) {
    counts.push(0);
  }
  for (i = 0; i < bytes.length; i++) {
    if ((bytes[i] & OPAQUE) !== OPAQUE) {
      return null;
    }
    counts[bytes[i] & 63] += 1;
  }
  var lengths = codeLengths(counts);
  var codes = codesFor(lengths);
  var table = [];
  for (i = 0; i < COLORS; i += 2) {
    table.push(lengths[i] | (lengths[i + 1] << 4));
  }

  var pieces = [];
  var size = table.length;
  var offset = 0;
  while (offset < bytes.length) {
    // How many pixels fit.
    var end = offset;
    var bits = 0;
    while (end < bytes.length) {
      var next = Math.min(end + step, bytes.length);
      var more = 0;
      for (i = end; i < next; i++) {
        more += lengths[bytes[i] & 63];
      }
      if (bits + more > room * 8) {
        break;
      }
      bits += more;
      end = next;
    }
    if (end === offset) {
      return null;
    }
    var data = [];
    var held = 0;
    var free = 8;
    for (i = offset; i < end; i++) {
      var code = codes[bytes[i] & 63];
      var left = lengths[bytes[i] & 63];
      while (left) {
        var take = Math.min(left, free);
        left -= take;
        free -= take;
        held |= ((code >>> left) & ((1 << take) - 1)) << free;
        if (!free) {
          data.push(held);
          held = 0;
          free = 8;
        }
      }
    }
    if (free < 8) {
      data.push(held);
    }
    size += data.length;
    pieces.push({ offset: offset, count: end - offset, data: data });
    offset = end;
  }
  return size < bytes.length ? { table: table, pieces: pieces } : null;
}

module.exports = { pack: pack, codeLengths: codeLengths };
