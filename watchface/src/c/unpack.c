#include "unpack.h"

bool pack_code_read(PackCode *code, const uint8_t *table, uint32_t size) {
  if (size != PACK_TABLE_SIZE) {
    return false;
  }
  int used = 0;
  int32_t left = 1;  /* codes of this length still free */
  code->count[0] = 0;
  for (int bits = 1; bits <= PACK_MAX_BITS; bits++) {
    code->count[bits] = 0;
    for (int color = 0; color < 64; color++) {
      if (((table[color / 2] >> (color % 2 * 4)) & 0xF) == bits) {
        code->colors[used++] = color;
        code->count[bits]++;
      }
    }
    left = left * 2 - code->count[bits];
    if (left < 0) {
      return false;
    }
  }
  /* Every code is in use, except in a painting of a single color. */
  return left == 0 || (used == 1 && code->count[1] == 1);
}

uint8_t pack_next(const PackCode *code, PackReader *reader) {
  int32_t value = 0;  /* the bits read so far */
  int32_t first = 0;  /* the first code of this length */
  int32_t index = 0;  /* its place in `colors` */
  for (int bits = 1; bits <= PACK_MAX_BITS && reader->bit < reader->size * 8; bits++) {
    value |= (reader->data[reader->bit / 8] >> (7 - reader->bit % 8)) & 1;
    reader->bit++;
    int32_t count = code->count[bits];
    if (value - first < count) {
      return 0xC0 | code->colors[index + value - first];
    }
    index += count;
    first = (first + count) << 1;
    value <<= 1;
  }
  return 0;
}

bool pack_check(const PackCode *code, const uint8_t *data, uint32_t size, uint32_t count) {
  PackReader reader = { .data = data, .size = size };
  for (uint32_t i = 0; i < count; i++) {
    if (!pack_next(code, &reader)) {
      return false;
    }
  }
  return (reader.bit + 7) / 8 == size;
}
