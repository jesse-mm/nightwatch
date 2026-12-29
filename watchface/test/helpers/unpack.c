/* Runs the watch's unpacker (src/c/unpack.c) for pack.test.js.
 * In: table (32 bytes), then per message a pixel count and a size (uint32) and
 * the data. Out: the pixels. Exit code 2 = bad table, 3 = bad message. */
#include <stdio.h>
#include <stdlib.h>
#include "../../src/c/unpack.h"

int main(void) {
  uint8_t table[PACK_TABLE_SIZE];
  PackCode code;
  uint32_t head[2];
  if (fread(table, 1, sizeof(table), stdin) != sizeof(table) || !pack_code_read(&code, table, sizeof(table))) {
    return 2;
  }
  while (fread(head, sizeof(uint32_t), 2, stdin) == 2) {
    uint8_t *data = malloc(head[1] + 1);
    if (fread(data, 1, head[1], stdin) != head[1] || !pack_check(&code, data, head[1], head[0])) {
      return 3;
    }
    PackReader reader = { .data = data, .size = head[1] };
    for (uint32_t i = 0; i < head[0]; i++) {
      putchar(pack_next(&code, &reader));
    }
    free(data);
  }
  return 0;
}
