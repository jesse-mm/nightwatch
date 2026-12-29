// Unpacks what src/pkjs/pack.js packed, written apart from the watch's C code.
export function unpack(table, pieces) {
  const lengths = table.flatMap((b) => [b & 15, b >> 4]);
  const colors = [];
  let code = 0;
  for (let bits = 1; bits <= 15; bits++, code *= 2) {
    lengths.forEach((n, color) => {
      if (n === bits) colors[(1 << bits) + code++] = color;
    });
  }
  const out = [];
  for (const { count, data } of pieces) {
    let bit = 0;
    for (let i = 0; i < count; i++) {
      let key = 1;
      do {
        key = key * 2 + ((data[bit >> 3] >> (7 - (bit & 7))) & 1);
        bit++;
      } while (colors[key] === undefined);
      out.push(0xC0 | colors[key]);
    }
    if (Math.ceil(bit / 8) !== data.length) throw new Error('data left over');
  }
  return Uint8Array.from(out);
}
