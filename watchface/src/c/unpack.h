#pragma once
/* Unpacks a painting's pixels as src/pkjs/pack.js packed them: a canonical
 * Huffman code over the 64 colors. No Pebble functions in here, so that
 * test/pack.test.js can compile and run it on a computer. */
#include <stdbool.h>
#include <stdint.h>

#define PACK_TABLE_SIZE 32
#define PACK_MAX_BITS 15

typedef struct {
  uint8_t colors[64];                 /* the colors, shortest code first */
  uint8_t count[PACK_MAX_BITS + 1];   /* how many codes have this length */
} PackCode;

typedef struct {
  const uint8_t *data;
  uint32_t size;
  uint32_t bit;                       /* next bit to read */
} PackReader;

/* Read the table with the code lengths; false if it is not a valid code. */
bool pack_code_read(PackCode *code, const uint8_t *table, uint32_t size);

/* Whether the data holds exactly `count` pixels. */
bool pack_check(const PackCode *code, const uint8_t *data, uint32_t size, uint32_t count);

/* The next pixel in the watch's format (0b11RRGGBB), or 0 at the end or for a
 * code that does not exist. */
uint8_t pack_next(const PackCode *code, PackReader *reader);
