/*
 * NightWatch — art first, time second.
 *
 * The phone (src/pkjs) fetches a painting already converted to this watch's
 * exact bitmap layout and streams it over AppMessage, packed (unpack.c). We put
 * the pixels straight into a GBitmap: no PNG decoding, so peak memory is one
 * bitmap. They come in a shuffled order, so the painting dissolves in.
 *
 * Gestures (watchfaces get no buttons, so we use the accelerometer "tap"):
 *   flick wrist → show the time for a minute (when "hide until flick" is on)
 * Every launch (also coming back from the menu) shows it the same way, and so
 * does the backlight turning on (Pebble Time 2 and Round 2).
 */
#include <pebble.h>
#include "unpack.h"

#define SETTINGS_KEY 1
/* The last painting, kept on the watch so it shows instantly on the next
 * launch (e.g. after the menu) instead of being sent again. ART_META_KEY holds
 * its id and size; the bytes follow in PERSIST_DATA_MAX_LENGTH pieces from
 * ART_DATA_KEY. Only where an app may store enough (1 MB on Pebble Time 2,
 * Round 2 and 2 Duo; 4 KB on older watches, too little for a painting). */
#define ART_META_KEY 2
#define ART_DATA_KEY 100
/* Paintings the phone sends ahead of time, each with the time it is due, so
 * the next one is hung on time even when the phone is away. QUEUE_META_KEY
 * holds the list (ArtQueue); slot i's bytes are in PERSIST_DATA_MAX_LENGTH
 * pieces from QUEUE_DATA_KEY + i * QUEUE_SLOT_KEYS. Only where an app may
 * store enough (see queue_capacity). */
#define QUEUE_META_KEY 3
#define QUEUE_DATA_KEY 1000
#define QUEUE_SLOT_KEYS 1000
#define QUEUE_MAX 3
/* Storage slots: the paintings sent ahead, plus one for the painting on show
 * when the first of them is hung, so that painting comes round again too. */
#define QUEUE_SLOTS (QUEUE_MAX + 1)
/* How long each painting sent ahead stays (QueueEvery): its next one is due
 * at the start of the next day, week or month. 0 = not told (no repeat). */
typedef enum { EveryNone = 0, EveryDay = 1, EveryWeek = 2, EveryMonth = 3 } QueueEvery;
/* How long a flick shows the time is a setting: 1..REVEAL_MAX_MIN minutes. */
#define REVEAL_MAX_MIN 60
/* The revealed time fades in and out in this many frames. */
#define FADE_STEPS 8
#define FADE_STEP_MS 40
#define HELLO_RETRIES 5

/* Color watches only (basalt, chalk, emery, gabbro), so the paintings can be
 * 8-bit and the inbox can be large. */
#define INBOX_SIZE 4096
/* Room for dictionary + tuple headers + the offset tuple. */
#define CHUNK_SIZE (INBOX_SIZE - 48)

/* Text sits this far from the screen edge. Round screens need more. */
#define MARGIN PBL_IF_ROUND_ELSE(10, 4)
#define BOX_PAD 3
#define AMPM_GAP 2
/* Time and date fonts per size (S, M, L). System fonts draw with some empty
 * space above the glyphs; the insets trim it so the box hugs the digits. Tune
 * in the emulator if a font changes. Only the M time font has AM/PM letters;
 * the others draw AM/PM separately in the date font. */
typedef struct {
  const char *time_font;
  const char *date_font;
  int8_t time_inset;
  int8_t date_inset;
  bool time_has_ampm;
} TextSize;

static const TextSize TEXT_SIZES[] = {
  { FONT_KEY_LECO_20_BOLD_NUMBERS, FONT_KEY_GOTHIC_14_BOLD, 6, 4, false },
  { FONT_KEY_LECO_26_BOLD_NUMBERS_AM_PM, FONT_KEY_LECO_20_BOLD_NUMBERS, 7, 6, true },
  { FONT_KEY_LECO_36_BOLD_NUMBERS, FONT_KEY_LECO_26_BOLD_NUMBERS_AM_PM, 10, 7, false },
};
#define SIZE_S 0

typedef enum { ClockAuto = 0, Clock12 = 1, Clock24 = 2 } ClockMode;
typedef enum { DateDayMonth = 0, DateMonthDay = 1, DateDay = 2 } DateFormat;
/* Separator between day and month: '-', '/' or '.'. */
static const char DATE_SEPARATORS[] = { '-', '/', '.' };
/* Where the time and date sit: row * 3 + column. */
/* Values are what the phone sends; RowCenter came later, hence 2. */
typedef enum { RowTop = 0, RowBottom = 1, RowCenter = 2 } TextRow;
typedef enum { ColLeft = 0, ColCenter = 1, ColRight = 2 } TextCol;
/* 2 was a double-flick toggle; older saved settings with it now mean Off. */
typedef enum { BoxOff = 0, BoxAlways = 1 } BoxMode;

typedef struct {
  bool show_time;
  uint8_t clock_mode;
  bool hide_ampm;
  bool show_date;
  uint8_t date_format;
  bool hide_until_shake;
  uint8_t box_mode;
  /* Added later: settings saved before these existed keep the defaults. */
  uint8_t reveal_minutes;
  uint8_t date_sep;
  uint8_t text_pos;
  uint8_t time_size;
  /* Width of the painting frame (if any), so the text sits on the painting. */
  uint8_t text_inset;
} Settings;

static Settings s_settings;
static Window *s_window;
static Layer *s_art_layer;
static Layer *s_text_layer;
static GBitmap *s_art;
static GSize s_screen;
static uint16_t s_stride;

static uint32_t s_expected;     /* bytes in the current transfer, 0 = none */
static uint32_t s_received;     /* highest byte written so far */
static bool s_packed;           /* the transfer is packed, with this code */
static PackCode s_code;
static bool s_art_ready;        /* a complete painting has been received */
static uint32_t s_art_id;       /* phone's id of the painting shown; 0 = none/partial */
static uint32_t s_pending_id;   /* id of the painting being received */
static bool s_art_unsaved;      /* received since the last save to storage */

typedef struct {
  uint32_t id;
  uint32_t size;
} ArtMeta;

/* A painting waiting in storage: its id, when it is due (Unix time) and its
 * storage slot. Kept sorted by `from`, so the first is the next one due.
 * `again`: shown before and planned again by the watch (see queue_repeat). */
typedef struct {
  uint32_t id;
  int32_t from;
  uint8_t slot;
  uint8_t again;
} QueuedArt;

typedef struct {
  uint8_t count;
  uint8_t every;                /* QueueEvery of the paintings */
  QueuedArt items[QUEUE_SLOTS];
} ArtQueue;

static ArtQueue s_queue;
static uint8_t s_queue_cap;     /* paintings the phone may send ahead, 0 = no queue */
static uint8_t s_slot_cap;      /* storage slots this watch has (QUEUE_SLOTS at most) */
/* The queued painting being received, written straight to storage. */
typedef struct {
  int slot;                     /* storage slot; -1 = none */
  uint32_t id;
  int32_t from;                 /* when it is due (Unix time) */
  uint8_t every;                /* QueueEvery */
  uint32_t size;
  uint32_t next;                /* next byte expected (chunks come in order) */
  bool packed;                  /* the chunks are packed, with this code */
  PackCode code;
} IncomingArt;

static IncomingArt s_incoming = { .slot = -1 };
static uint32_t s_report_id;    /* the painting the next QueueReport answers for */
static int s_report_tries;

static bool s_revealed;         /* shown, or fading in or out */
static AppTimer *s_reveal_timer;
static int s_fade_level;        /* 0 = hidden .. FADE_STEPS = fully shown */
static int s_fade_dir;          /* +1 fading in, -1 fading out */
static AppTimer *s_fade_timer;
static bool s_tap_subscribed;
static int s_hello_tries;

static GFont s_time_font;
static GFont s_date_font;
static char s_time_text[12];
static char s_ampm_text[4];
static char s_date_text[8];
static bool s_permission_hint;  /* the user still has to allow internet access */

/* ---------------------------------------------------------------- settings */

static void default_settings(void) {
  s_settings = (Settings){
    .show_time = true,
    .clock_mode = ClockAuto,
    .hide_ampm = false,
    .show_date = true,
    .date_format = DateDay,
    .date_sep = 1, /* '/' (DATE_SEPARATORS) */
    .hide_until_shake = true,
    .box_mode = BoxOff,
    .reveal_minutes = 1,
    /* Bottom-right corner on rectangular screens, bottom-center on round ones. */
    .text_pos = RowBottom * 3 + PBL_IF_ROUND_ELSE(ColCenter, ColRight),
    .time_size = SIZE_S,
  };
}

static void load_settings(void) {
  default_settings();
  if (persist_exists(SETTINGS_KEY)) {
    persist_read_data(SETTINGS_KEY, &s_settings, sizeof(s_settings));
  }
}

static const TextSize *text_size(void) {
  return &TEXT_SIZES[s_settings.time_size < ARRAY_LENGTH(TEXT_SIZES) ? s_settings.time_size : SIZE_S];
}

static void load_fonts(void) {
  s_time_font = fonts_get_system_font(text_size()->time_font);
  s_date_font = fonts_get_system_font(text_size()->date_font);
}

static bool any_text_enabled(void) {
  return s_settings.show_time || s_settings.show_date;
}

/* The hint comes and goes with the time. */
static bool anything_to_show(void) {
  return any_text_enabled() || s_permission_hint;
}

/* -------------------------------------------------------------------- time */

static void update_strings(void) {
  time_t now = time(NULL);
  struct tm *t = localtime(&now);

  bool use24 = s_settings.clock_mode == Clock24 ||
               (s_settings.clock_mode == ClockAuto && clock_is_24h_style());
  s_ampm_text[0] = '\0';
  if (use24) {
    strftime(s_time_text, sizeof(s_time_text), "%H:%M", t);
  } else {
    bool ampm_inline = !s_settings.hide_ampm && text_size()->time_has_ampm;
    strftime(s_time_text, sizeof(s_time_text), ampm_inline ? "%I:%M %p" : "%I:%M", t);
    if (!s_settings.hide_ampm && !ampm_inline) {
      strftime(s_ampm_text, sizeof(s_ampm_text), "%p", t);
    }
    if (s_time_text[0] == '0') {  /* "09:41" → "9:41" */
      memmove(s_time_text, s_time_text + 1, strlen(s_time_text));
    }
  }
  char format[8];
  char sep = DATE_SEPARATORS[s_settings.date_sep < sizeof(DATE_SEPARATORS) ? s_settings.date_sep : 0];
  if (s_settings.date_format == DateDay) {
    snprintf(format, sizeof(format), "%%d");
  } else if (s_settings.date_format == DateMonthDay) {
    snprintf(format, sizeof(format), "%%m%c%%d", sep);
  } else {
    snprintf(format, sizeof(format), "%%d%c%%m", sep);
  }
  strftime(s_date_text, sizeof(s_date_text), format, t);
}

/* --------------------------------------------------------------- messaging */

/* The ids of the paintings we keep for later, next due first (none: no tuple). */
static void write_queue_ids(DictionaryIterator *it) {
  if (s_queue.count) {
    uint32_t ids[QUEUE_SLOTS];
    for (int i = 0; i < s_queue.count; i++) {
      ids[i] = s_queue.items[i].id;
    }
    dict_write_data(it, MESSAGE_KEY_QueueIds, (const uint8_t *)ids, s_queue.count * sizeof(uint32_t));
  }
}

static void send_hello(int32_t reason) {
  DictionaryIterator *it;
  if (app_message_outbox_begin(&it) != APP_MSG_OK) {
    return;
  }
  if (reason == 1) {
    s_permission_hint = false;  /* the phone answers with the current state */
  }
  dict_write_int32(it, MESSAGE_KEY_Hello, reason);
  dict_write_int32(it, MESSAGE_KEY_ScreenW, s_screen.w);
  dict_write_int32(it, MESSAGE_KEY_ScreenH, s_screen.h);
  dict_write_int32(it, MESSAGE_KEY_RowStride, s_stride);
  dict_write_int32(it, MESSAGE_KEY_IsRound, PBL_IF_ROUND_ELSE(1, 0));
  dict_write_int32(it, MESSAGE_KEY_ChunkSize, CHUNK_SIZE);
  /* The watch's own clock style, so the settings page knows if "Auto" is 12h. */
  dict_write_int32(it, MESSAGE_KEY_Is24h, clock_is_24h_style() ? 1 : 0);
  /* The painting we already show (restored from storage): the phone skips
   * sending it again when it would send the same one. */
  dict_write_int32(it, MESSAGE_KEY_ArtId, (int32_t)s_art_id);
  /* Room for paintings sent ahead, and the ones we have (next due first). */
  dict_write_int32(it, MESSAGE_KEY_QueueCap, s_queue_cap);
  /* We can unpack paintings (unpack.c). */
  dict_write_int32(it, MESSAGE_KEY_Packing, 1);
  write_queue_ids(it);
  app_message_outbox_send();
}

static void hello_retry(void *data) {
  send_hello(1);
}

static void queue_report_retry(void *data);

/* After a painting sent ahead (s_report_id), tell the phone which paintings
 * we keep now: it counts a painting as stored only when it is in this list. */
static void send_queue_report(void) {
  DictionaryIterator *it;
  if (app_message_outbox_begin(&it) != APP_MSG_OK) {
    /* Busy (e.g. a Hello on its way): try again shortly. */
    if (s_report_tries++ < HELLO_RETRIES) {
      app_timer_register(500 * s_report_tries, queue_report_retry, NULL);
    }
    return;
  }
  dict_write_int32(it, MESSAGE_KEY_QueueReport, s_queue.count);
  dict_write_int32(it, MESSAGE_KEY_ArtId, (int32_t)s_report_id);
  write_queue_ids(it);
  app_message_outbox_send();
}

static void queue_report_retry(void *data) {
  send_queue_report();
}

static void outbox_failed(DictionaryIterator *it, AppMessageResult reason, void *ctx) {
  if (dict_find(it, MESSAGE_KEY_QueueReport)) {
    if (s_report_tries++ < HELLO_RETRIES) {
      app_timer_register(500 * s_report_tries, queue_report_retry, NULL);
    }
    return;
  }
  /* The phone side may not be running yet; it also pings us when it is ready. */
  if (s_hello_tries++ < HELLO_RETRIES) {
    app_timer_register(1000 * s_hello_tries, hello_retry, NULL);
  }
}

static void apply_tap_subscription(void);
static void reveal(void);

/* The order the painting's bytes arrive in: a fixed shuffle of 0..n-1, so a
 * new painting dissolves in pixel by pixel. Byte k of the transfer belongs at
 * scatter(k). Same function as src/pkjs/scatter.js: keep the two identical.
 * A 4-round Feistel network on 2 * s_scatter_half bits (the smallest even
 * number that covers n), walked until it lands below n. */
static int s_scatter_half;

static void scatter_begin(uint32_t n) {
  s_scatter_half = 1;
  while (((uint32_t)1 << (2 * s_scatter_half)) < n) {
    s_scatter_half++;
  }
}

static uint32_t scatter(uint32_t k, uint32_t n) {
  static const uint32_t keys[4] = { 0x7f4a7c15u, 0x2545f491u, 0x9e3779b9u, 0x6c8e9cf5u };
  const int half = s_scatter_half;
  const uint32_t mask = ((uint32_t)1 << half) - 1;
  uint32_t x = k;
  do {
    uint32_t l = x >> half;
    uint32_t r = x & mask;
    for (int i = 0; i < 4; i++) {
      uint32_t f = ((r + keys[i]) * 0x9e3779b1u) >> (32 - half);
      uint32_t next = l ^ f;
      l = r;
      r = next;
    }
    x = (l << half) | r;
  } while (x >= n);
  return x;
}

/* Read the code of a packed transfer that begins; false if it isn't packed. */
static bool read_code(DictionaryIterator *iter, PackCode *code) {
  Tuple *t = dict_find(iter, MESSAGE_KEY_PackCodes);
  return t && pack_code_read(code, t->value->data, t->length);
}

/* The pixels in a packed message for `total` pixels, 0 if it is damaged. */
static uint32_t packed_count(DictionaryIterator *iter, const Tuple *t, const PackCode *code,
                             uint32_t offset, uint32_t total) {
  Tuple *c = dict_find(iter, MESSAGE_KEY_PackCount);
  uint32_t count = c ? c->value->uint32 : 0;
  if (offset > total || count > total - offset || !pack_check(code, t->value->data, t->length, count)) {
    APP_LOG(APP_LOG_LEVEL_WARNING, "damaged pixels at %lu", (unsigned long)offset);
    return 0;
  }
  return count;
}

static void handle_image(DictionaryIterator *iter) {
  Tuple *t;
  uint32_t total = (uint32_t)s_stride * s_screen.h;

  if ((t = dict_find(iter, MESSAGE_KEY_ImgBegin))) {
    s_expected = (t->value->uint32 == total) ? total : 0;
    s_received = 0;
    s_packed = read_code(iter, &s_code);
    scatter_begin(total);
    Tuple *id = dict_find(iter, MESSAGE_KEY_ArtId);
    s_pending_id = id ? id->value->uint32 : 0;
    s_art_id = 0; /* the bitmap is being overwritten */
    if (!s_expected) {
      APP_LOG(APP_LOG_LEVEL_WARNING, "image size %lu != %lu", (unsigned long)t->value->uint32,
              (unsigned long)total);
    }
  }
  if ((t = dict_find(iter, MESSAGE_KEY_ImgChunk)) && s_expected && s_art) {
    Tuple *o = dict_find(iter, MESSAGE_KEY_ImgOffset);
    uint32_t offset = o ? o->value->uint32 : s_received;
    uint32_t len = t->length;
    if (offset + len <= s_expected) {
      /* Each byte to its own place: the painting fills in at random. */
      uint8_t *dst = gbitmap_get_data(s_art);
      const uint8_t *src = t->value->data;
      for (uint32_t i = 0; i < len; i++) {
        dst[scatter(offset + i, s_expected)] = src[i];
      }
      if (offset + len > s_received) {
        s_received = offset + len;
      }
      layer_mark_dirty(s_art_layer);
    }
  }
  if ((t = dict_find(iter, MESSAGE_KEY_ImgPacked)) && s_expected && s_packed && s_art) {
    Tuple *o = dict_find(iter, MESSAGE_KEY_ImgOffset);
    uint32_t offset = o ? o->value->uint32 : s_received;
    /* After a gap the painting can't become complete, so don't count it. */
    uint32_t count = offset <= s_received ? packed_count(iter, t, &s_code, offset, s_expected) : 0;
    if (count) {
      uint8_t *dst = gbitmap_get_data(s_art);
      PackReader reader = { .data = t->value->data, .size = t->length };
      for (uint32_t i = 0; i < count; i++) {
        dst[scatter(offset + i, s_expected)] = pack_next(&s_code, &reader);
      }
      if (offset + count > s_received) {
        s_received = offset + count;
      }
      layer_mark_dirty(s_art_layer);
    }
  }
  if ((t = dict_find(iter, MESSAGE_KEY_ImgEnd)) && s_expected) {
    s_art_ready = s_received >= s_expected;
    if (s_art_ready) {
      s_art_id = s_pending_id;
      s_art_unsaved = true;
    }
    s_expected = 0;
    layer_mark_dirty(s_art_layer);
    layer_mark_dirty(s_text_layer);
  }
}

static void handle_queue(DictionaryIterator *iter);

static bool read_int(DictionaryIterator *iter, uint32_t key, int32_t *out) {
  Tuple *t = dict_find(iter, key);
  if (!t) {
    return false;
  }
  *out = t->value->int32;
  return true;
}

static void inbox_received(DictionaryIterator *iter, void *ctx) {
  int32_t v;
  bool changed = false;

  if (dict_find(iter, MESSAGE_KEY_PhoneReady)) {
    s_hello_tries = 0;
    send_hello(1);
  }

  if (read_int(iter, MESSAGE_KEY_ShowTime, &v)) { s_settings.show_time = v; changed = true; }
  if (read_int(iter, MESSAGE_KEY_ClockMode, &v)) { s_settings.clock_mode = v; changed = true; }
  if (read_int(iter, MESSAGE_KEY_HideAmPm, &v)) { s_settings.hide_ampm = v; changed = true; }
  if (read_int(iter, MESSAGE_KEY_ShowDate, &v)) { s_settings.show_date = v; changed = true; }
  if (read_int(iter, MESSAGE_KEY_DateFormat, &v)) { s_settings.date_format = v; changed = true; }
  if (read_int(iter, MESSAGE_KEY_DateSep, &v)) { s_settings.date_sep = v; changed = true; }
  if (read_int(iter, MESSAGE_KEY_HideUntilShake, &v)) { s_settings.hide_until_shake = v; changed = true; }
  if (read_int(iter, MESSAGE_KEY_BoxMode, &v)) { s_settings.box_mode = v; changed = true; }
  if (read_int(iter, MESSAGE_KEY_TextPos, &v) && v >= 0 && v < 9) { s_settings.text_pos = v; changed = true; }
  if (read_int(iter, MESSAGE_KEY_TimeSize, &v) && v >= 0 && v < (int32_t)ARRAY_LENGTH(TEXT_SIZES)) {
    s_settings.time_size = v;
    changed = true;
  }
  if (read_int(iter, MESSAGE_KEY_TextInset, &v)) { s_settings.text_inset = v < 0 ? 0 : (v > 60 ? 60 : v); changed = true; }
  if (read_int(iter, MESSAGE_KEY_RevealMinutes, &v)) {
    s_settings.reveal_minutes = v < 1 ? 1 : (v > REVEAL_MAX_MIN ? REVEAL_MAX_MIN : v);
    changed = true;
  }

  if (changed) {
    persist_write_data(SETTINGS_KEY, &s_settings, sizeof(s_settings));
    load_fonts();
    update_strings();
    apply_tap_subscription();
    layer_mark_dirty(s_text_layer);
  }

  if (read_int(iter, MESSAGE_KEY_PermissionHint, &v)) {
    s_permission_hint = v;
    apply_tap_subscription();
    reveal();
    layer_mark_dirty(s_text_layer);
  }

  handle_image(iter);
  handle_queue(iter);
}

/* ---------------------------------------------------------------- gestures */

static void fade_step(void *data) {
  s_fade_level += s_fade_dir;
  if (s_fade_level <= 0 || s_fade_level >= FADE_STEPS) {
    s_fade_level = s_fade_level <= 0 ? 0 : FADE_STEPS;
    s_fade_timer = NULL;
    if (s_fade_level == 0) {
      s_revealed = false;
    }
  } else {
    s_fade_timer = app_timer_register(FADE_STEP_MS, fade_step, NULL);
  }
  layer_mark_dirty(s_text_layer);
}

/* Fade in (+1) or out (-1) from wherever the fade is now. */
static void fade(int dir) {
  s_fade_dir = dir;
  if (!s_fade_timer) {
    s_fade_timer = app_timer_register(FADE_STEP_MS, fade_step, NULL);
  }
}

static void reveal_timeout(void *data) {
  s_reveal_timer = NULL;
  fade(-1);
}

static uint32_t reveal_ms(void) {
  uint8_t m = s_settings.reveal_minutes;
  return (uint32_t)(m < 1 ? 1 : m) * 60000u;
}

/* Show the time for the chosen minutes (when "hide until flick" is on). */
static void reveal(void) {
  if (!s_settings.hide_until_shake || !anything_to_show()) {
    return;
  }
  s_revealed = true;
  fade(+1);
  if (s_reveal_timer) {
    app_timer_reschedule(s_reveal_timer, reveal_ms());
  } else {
    s_reveal_timer = app_timer_register(reveal_ms(), reveal_timeout, NULL);
  }
}

static void tap_handler(AccelAxisType axis, int32_t direction) {
  reveal();
  layer_mark_dirty(s_text_layer);
}

/* The backlight service only works on Pebble Time 2, Round 2 and 2 Duo;
 * on older watches the SDK defines it as a do-nothing macro. */
#ifndef backlight_service_subscribe
#define HAS_BACKLIGHT_SERVICE 1
/* The screen lit up (a button, a wrist shake): show the time too. */
static void backlight_handler(bool on) {
  if (on) {
    reveal();
  }
}
#endif

/* Only listen to the accelerometer and backlight when a setting needs it
 * (battery). */
static void apply_tap_subscription(void) {
  bool want = anything_to_show() && s_settings.hide_until_shake;
  if (want && !s_tap_subscribed) {
    accel_tap_service_subscribe(tap_handler);
#ifdef HAS_BACKLIGHT_SERVICE
    backlight_service_subscribe(backlight_handler);
#endif
  } else if (!want && s_tap_subscribed) {
    accel_tap_service_unsubscribe();
#ifdef HAS_BACKLIGHT_SERVICE
    backlight_service_unsubscribe();
#endif
  }
  s_tap_subscribed = want;
}

/* ----------------------------------------------------------------- drawing */

static void art_update(Layer *layer, GContext *ctx) {
  GRect bounds = layer_get_bounds(layer);
  graphics_context_set_fill_color(ctx, GColorBlack);
  graphics_fill_rect(ctx, bounds, 0, GCornerNone);
  if (s_art && (s_art_ready || s_received > 0)) {
    graphics_context_set_compositing_mode(ctx, GCompOpAssign);
    graphics_draw_bitmap_in_rect(ctx, s_art, bounds);
  }
}

/* White text with a 1px black outline: readable on most paintings without
 * covering any of them. */
static void draw_outlined(GContext *ctx, const char *text, GFont font, GRect r,
                          GTextAlignment align) {
  static const int8_t offsets[4][2] = { { -1, 0 }, { 1, 0 }, { 0, -1 }, { 0, 1 } };
  graphics_context_set_text_color(ctx, GColorBlack);
  for (int i = 0; i < 4; i++) {
    GRect o = GRect(r.origin.x + offsets[i][0], r.origin.y + offsets[i][1], r.size.w, r.size.h);
    graphics_draw_text(ctx, text, font, o, GTextOverflowModeFill, align, NULL);
  }
  graphics_context_set_text_color(ctx, GColorWhite);
  graphics_draw_text(ctx, text, font, r, GTextOverflowModeFill, align, NULL);
}

/* White text, on the box or with an outline. */
static void draw_text(GContext *ctx, const char *text, GFont font, GRect r, GTextAlignment align,
                      bool boxed) {
  if (boxed) {
    graphics_context_set_text_color(ctx, GColorWhite);
    graphics_draw_text(ctx, text, font, r, GTextOverflowModeFill, align, NULL);
  } else {
    draw_outlined(ctx, text, font, r, align);
  }
}

/* One 8-bit color (0b11RRGGBB) part of the way from `from` to `to`. Each channel
 * has only 4 levels, so a 2x2 ordered dither (`d` = 0..3) fills in between. */
static uint8_t mix(uint8_t from, uint8_t to, int level, int d) {
  uint8_t out = 0xC0;
  for (int shift = 0; shift < 6; shift += 2) {
    int a = (from >> shift) & 3;
    int b = (to >> shift) & 3;
    int v = a * (FADE_STEPS - level) + b * level;
    out |= ((8 * v + (2 * d + 1) * FADE_STEPS) / (8 * FADE_STEPS)) << shift;
  }
  return out;
}

/* Text can't be drawn see-through, so after drawing it, blend `r` of the frame
 * back toward the painting under it (s_art holds it pixel for pixel). */
static void fade_rect(GContext *ctx, GRect r, int level) {
  static const uint8_t dither[2][2] = { { 0, 2 }, { 3, 1 } };
  GBitmap *fb = graphics_capture_frame_buffer(ctx);
  if (!fb) {
    return;
  }
  const uint8_t *art = gbitmap_get_data(s_art);
  int16_t y0 = r.origin.y < 0 ? 0 : r.origin.y;
  int16_t y1 = r.origin.y + r.size.h > s_screen.h ? s_screen.h : r.origin.y + r.size.h;
  for (int16_t y = y0; y < y1; y++) {
    GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
    int16_t x0 = r.origin.x > row.min_x ? r.origin.x : row.min_x;
    int16_t x1 = r.origin.x + r.size.w - 1 < row.max_x ? r.origin.x + r.size.w - 1 : row.max_x;
    const uint8_t *under = art + (size_t)y * s_stride;
    for (int16_t x = x0; x <= x1; x++) {
      row.data[x] = mix(under[x], row.data[x], level, dither[y & 1][x & 1]);
    }
  }
  graphics_release_frame_buffer(ctx, fb);
}

static GSize measure(const char *text, GFont font, int16_t max_w) {
  return graphics_text_layout_get_content_size(text, font, GRect(0, 0, max_w, 60),
                                               GTextOverflowModeFill, GTextAlignmentLeft);
}

/* A small box at the edge away from the time: the Pebble app is waiting for the
 * user to allow internet access, and no new paintings arrive until then. */
static void draw_permission_hint(GContext *ctx, GRect area, bool fading) {
  bool dutch = strncmp(i18n_get_system_locale(), "nl", 2) == 0;
  const char *text = dutch ? "Sta internet toe in de Pebble-app"
                           : "Allow internet in the Pebble app";
  bool large = area.size.w >= 200;
  GFont font = fonts_get_system_font(large ? FONT_KEY_GOTHIC_18_BOLD : FONT_KEY_GOTHIC_14_BOLD);
  int16_t inset = large ? 5 : 4;  /* empty space above the letters */

  int16_t margin = MARGIN + s_settings.text_inset + BOX_PAD;
  int16_t edge = margin + PBL_IF_ROUND_ELSE(8, 0);
  int16_t max_w = PBL_IF_ROUND_ELSE(area.size.w * 3 / 5, area.size.w - 2 * margin);
  GSize size = measure(text, font, max_w);
  int16_t h = size.h - inset;
  bool at_bottom = s_settings.text_pos / 3 == RowTop;
  int16_t top = at_bottom ? area.origin.y + area.size.h - edge - h : area.origin.y + edge;
  int16_t left = area.origin.x + (area.size.w - size.w) / 2;

  GRect box = GRect(left - BOX_PAD, top - BOX_PAD, size.w + 2 * BOX_PAD, h + 2 * BOX_PAD);
  graphics_context_set_fill_color(ctx, GColorBlack);
  graphics_fill_rect(ctx, box, 3, GCornersAll);
  /* As wide as when measured, so the lines break in the same places. */
  draw_text(ctx, text, font,
            GRect(area.origin.x + (area.size.w - max_w) / 2, top - inset, max_w, size.h),
            GTextAlignmentCenter, true);
  if (fading) {
    fade_rect(ctx, box, s_fade_level);
  }
}

static void text_update(Layer *layer, GContext *ctx) {
  if (!anything_to_show()) {
    return;
  }
  /* Until the first painting arrives, always show the time so the face is
   * never just black. */
  bool hiding = s_settings.hide_until_shake && s_art_ready;
  if (hiding && !s_revealed) {
    return;
  }

#if PBL_API_EXISTS(layer_get_unobstructed_bounds)
  GRect area = layer_get_unobstructed_bounds(layer);
#else
  GRect area = layer_get_bounds(layer);
#endif

  bool fading = hiding && s_fade_level < FADE_STEPS && s_art;
  /* No room for both while the timeline peek covers part of the screen. */
  if (s_permission_hint && area.size.h == s_screen.h) {
    draw_permission_hint(ctx, area, fading);
  }
  if (!any_text_enabled()) {
    return;
  }

  const TextSize *size = text_size();
  bool show_time = s_settings.show_time;
  bool show_date = s_settings.show_date;
  bool show_ampm = show_time && s_ampm_text[0];
  GSize ts = show_time ? measure(s_time_text, s_time_font, area.size.w) : GSize(0, 0);
  GSize as = show_ampm ? measure(s_ampm_text, s_date_font, area.size.w) : GSize(0, 0);
  GSize ds = show_date ? measure(s_date_text, s_date_font, area.size.w) : GSize(0, 0);

  /* Visible heights (without the font's built-in top space). */
  int16_t time_h = show_time ? ts.h - size->time_inset : 0;
  int16_t ampm_h = show_ampm ? as.h - size->date_inset : 0;
  int16_t date_h = show_date ? ds.h - size->date_inset : 0;
  int16_t gap = (show_time && show_date) ? 2 : 0;
  /* AM/PM (when drawn separately) sits after the digits, bottom-aligned. */
  int16_t line_w = ts.w + (show_ampm ? AMPM_GAP + as.w : 0);
  int16_t block_w = line_w > ds.w ? line_w : ds.w;
  int16_t block_h = time_h + date_h + gap;

  TextRow row = s_settings.text_pos / 3;
  /* Round screens only offer top or bottom, always centered. */
  TextCol col = PBL_IF_ROUND_ELSE(ColCenter, s_settings.text_pos % 3);
  /* Round screens keep the text a little further in from the top and bottom.
   * With a painting frame, the text sits inside it, on the painting. */
  int16_t margin = MARGIN + s_settings.text_inset;
  int16_t edge = margin + PBL_IF_ROUND_ELSE(8, 0);
  int16_t top = row == RowTop      ? area.origin.y + edge
              : row == RowCenter ? area.origin.y + (area.size.h - block_h) / 2
                                 : area.origin.y + area.size.h - edge - block_h;
  int16_t left = col == ColLeft    ? area.origin.x + margin
               : col == ColRight   ? area.origin.x + area.size.w - margin - block_w
                                   : area.origin.x + (area.size.w - block_w) / 2;
  GTextAlignment align = col == ColLeft    ? GTextAlignmentLeft
                       : col == ColRight   ? GTextAlignmentRight
                                           : GTextAlignmentCenter;

  bool boxed = s_settings.box_mode == BoxAlways;
  if (boxed) {
    graphics_context_set_fill_color(ctx, GColorBlack);
    graphics_fill_rect(ctx, GRect(left - BOX_PAD, top - BOX_PAD, block_w + 2 * BOX_PAD,
                                  block_h + 2 * BOX_PAD), 3, GCornersAll);
  }

  int16_t y = top;
  if (show_date) {
    draw_text(ctx, s_date_text, s_date_font, GRect(left, y - size->date_inset, block_w, ds.h),
              align, boxed);
    y += date_h + gap;
  }
  if (show_time) {
    int16_t x = col == ColLeft    ? left
              : col == ColRight   ? left + block_w - line_w
                                  : left + (block_w - line_w) / 2;
    /* Left-aligned in a slightly wider box so the measured text never wraps. */
    draw_text(ctx, s_time_text, s_time_font, GRect(x, y - size->time_inset, ts.w + 4, ts.h),
              GTextAlignmentLeft, boxed);
    if (show_ampm) {
      int16_t ampm_top = y + time_h - ampm_h;
      draw_text(ctx, s_ampm_text, s_date_font,
                GRect(x + ts.w + AMPM_GAP, ampm_top - size->date_inset, as.w + 4, as.h),
                GTextAlignmentLeft, boxed);
    }
  }

  if (fading) {
    /* The box, or the text with its outline and some slack for glyph edges. */
    int16_t pad = BOX_PAD + 2;
    fade_rect(ctx, GRect(left - pad, top - pad, block_w + 2 * pad, block_h + 2 * pad),
              s_fade_level);
  }
}

static bool queue_advance(void);

static void tick_handler(struct tm *t, TimeUnits changed) {
  update_strings();
  layer_mark_dirty(s_text_layer);
  /* A painting sent ahead is due: hang it ourselves, phone or not. */
  bool hung = queue_advance();
  if (hung || (changed & DAY_UNIT)) {
    send_hello(2);  /* new day → the phone hangs a new painting (or learns ours) */
  }
}

#if PBL_API_EXISTS(unobstructed_area_service_subscribe)
static void unobstructed_change(AnimationProgress progress, void *ctx) {
  layer_mark_dirty(s_text_layer);
}
#endif

/* ----------------------------------------------------------------- storage */

static size_t art_size(void) {
  return (size_t)s_stride * s_screen.h;
}

static bool can_store_art(void) {
  /* Room for the painting plus settings and some slack. */
  return persist_get_max_size() >= art_size() + 2048;
}

/* Keep the painting for the next launch. Called on exit, as the storage guide
 * recommends (writing ~45-70 KB can pause the watch briefly). */
static void save_art(void) {
  if (!s_art || !s_art_ready || !s_art_unsaved || !s_art_id || !can_store_art()) {
    return;
  }
  /* Drop the old description first, so a half-written painting is never used. */
  persist_delete(ART_META_KEY);
  const uint8_t *data = gbitmap_get_data(s_art);
  size_t size = art_size();
  for (size_t offset = 0, key = ART_DATA_KEY; offset < size; offset += PERSIST_DATA_MAX_LENGTH, key++) {
    size_t len = size - offset < PERSIST_DATA_MAX_LENGTH ? size - offset : PERSIST_DATA_MAX_LENGTH;
    if (persist_write_data(key, data + offset, len) != (int)len) {
      APP_LOG(APP_LOG_LEVEL_WARNING, "could not save the painting at %u", (unsigned)offset);
      return;
    }
  }
  ArtMeta meta = { .id = s_art_id, .size = size };
  persist_write_data(ART_META_KEY, &meta, sizeof(meta));
  s_art_unsaved = false;
}

/* Show the painting kept by the last launch, if it fits this screen. */
static void restore_art(void) {
  ArtMeta meta;
  if (!s_art || !persist_exists(ART_META_KEY) ||
      persist_read_data(ART_META_KEY, &meta, sizeof(meta)) != (int)sizeof(meta) ||
      meta.size != art_size() || !meta.id) {
    return;
  }
  uint8_t *data = gbitmap_get_data(s_art);
  for (size_t offset = 0, key = ART_DATA_KEY; offset < meta.size; offset += PERSIST_DATA_MAX_LENGTH, key++) {
    size_t len = meta.size - offset < PERSIST_DATA_MAX_LENGTH ? meta.size - offset : PERSIST_DATA_MAX_LENGTH;
    if (persist_read_data(key, data + offset, len) != (int)len) {
      memset(data, 0xC0, meta.size);
      return;
    }
  }
  s_art_id = meta.id;
  s_art_ready = true;
}

/* ------------------------------------------------------------------- queue */

/* How many paintings fit in storage besides the one shown (and the settings). */
static uint8_t queue_capacity(void) {
  size_t size = art_size();
  int max = persist_get_max_size();
  if (!s_art || !size || max < (int)(2 * size + 4096)) {
    return 0;
  }
  size_t slots = ((size_t)max - size - 4096) / size;
  return slots > QUEUE_SLOTS ? QUEUE_SLOTS : slots;
}

static uint32_t slot_key(int slot) {
  return QUEUE_DATA_KEY + (uint32_t)slot * QUEUE_SLOT_KEYS;
}

static void queue_save(void) {
  persist_write_data(QUEUE_META_KEY, &s_queue, sizeof(s_queue));
}

static void queue_load(void) {
  s_slot_cap = queue_capacity();
  s_queue_cap = s_slot_cap > QUEUE_MAX ? QUEUE_MAX : s_slot_cap;
  s_queue = (ArtQueue){ 0 };
  if (!s_queue_cap || !persist_exists(QUEUE_META_KEY) ||
      persist_read_data(QUEUE_META_KEY, &s_queue, sizeof(s_queue)) != (int)sizeof(s_queue) ||
      s_queue.count > s_slot_cap || s_queue.every > EveryMonth) {
    s_queue = (ArtQueue){ 0 };
    return;
  }
  for (int i = 0; i < s_queue.count; i++) {
    if (s_queue.items[i].slot >= s_slot_cap) {
      s_queue = (ArtQueue){ 0 };
      return;
    }
  }
}

/* Drop items [from, to) from the list. */
static void queue_remove(int from, int to) {
  memmove(&s_queue.items[from], &s_queue.items[to], (s_queue.count - to) * sizeof(QueuedArt));
  s_queue.count -= to - from;
}

static int queue_find(uint32_t id) {
  for (int i = 0; i < s_queue.count; i++) {
    if (s_queue.items[i].id == id) {
      return i;
    }
  }
  return -1;
}

/* A slot that no stored painting uses and no painting being received writes
 * to: two paintings in one slot mix their bytes. */
static int queue_free_slot(void) {
  for (int slot = 0; slot < s_slot_cap; slot++) {
    bool used = s_incoming.slot == slot;
    for (int i = 0; i < s_queue.count; i++) {
      used = used || s_queue.items[i].slot == slot;
    }
    if (!used) {
      return slot;
    }
  }
  return -1;
}

static void queue_insert(uint32_t id, int32_t from, uint8_t slot, bool again);

/* Local midnight at the start of the period after the one starting at `from`. */
static time_t next_period(time_t from, uint8_t every) {
  struct tm t = *localtime(&from);
  t.tm_hour = 0;
  t.tm_min = 0;
  t.tm_sec = 0;
  if (every == EveryMonth) {
    t.tm_mon += 1;
    t.tm_mday = 1;
  } else {
    t.tm_mday += every == EveryWeek ? 7 : 1;
  }
  t.tm_isdst = -1;
  return mktime(&t);
}

/* Plan paintings that were on show again, in their order, after the last one
 * still to come and after now. So a watch away from the phone shows its
 * paintings in turn and never runs out. The phone drops them (QueueKeep) and
 * sends new ones when it is back. */
static void queue_repeat(const QueuedArt *items, int n) {
  if (s_queue.every == EveryNone) {
    return;
  }
  time_t now = time(NULL);
  time_t after = 0;
  for (int i = 0; i < n; i++) {
    after = items[i].from > after ? items[i].from : after;
  }
  for (int i = 0; i < s_queue.count; i++) {
    after = s_queue.items[i].from > after ? s_queue.items[i].from : after;
  }
  for (int i = 0; i < n; i++) {
    /* At most a few years of days after a long time off: never a hang. */
    int steps = 0;
    do {
      after = next_period(after, s_queue.every);
    } while (after <= now && after > 0 && ++steps < 2000);
    if (after <= now) {
      return;
    }
    queue_insert(items[i].id, (int32_t)after, items[i].slot, true);
  }
}

static int s_keep_slot;

/* Copy the painting on show (a whole one, not in the queue and not one of
 * the `n` paintings in `leaving`) to a free slot, so it comes round again
 * after the paintings sent ahead. The slot is in s_keep_slot. Returns false
 * when there is no room, no repeat or nothing to keep. */
static bool keep_shown_art(const QueuedArt *leaving, int n) {
  if (s_queue.every == EveryNone || !s_art_ready || !s_art_id || queue_find(s_art_id) >= 0) {
    return false;
  }
  s_keep_slot = -1;
  for (int slot = 0; slot < s_slot_cap && s_keep_slot < 0; slot++) {
    /* Not the slot a painting from the phone is being written to. */
    bool used = s_incoming.slot == slot;
    for (int i = 0; i < s_queue.count; i++) {
      used = used || s_queue.items[i].slot == slot;
    }
    for (int i = 0; i < n; i++) {
      used = used || leaving[i].slot == slot || leaving[i].id == s_art_id;
    }
    s_keep_slot = used ? -1 : slot;
  }
  if (s_keep_slot < 0) {
    return false;
  }
  const uint8_t *data = gbitmap_get_data(s_art);
  size_t size = art_size();
  for (size_t offset = 0, key = slot_key(s_keep_slot); offset < size; offset += PERSIST_DATA_MAX_LENGTH, key++) {
    size_t len = size - offset < PERSIST_DATA_MAX_LENGTH ? size - offset : PERSIST_DATA_MAX_LENGTH;
    if (persist_write_data(key, data + offset, len) != (int)len) {
      APP_LOG(APP_LOG_LEVEL_WARNING, "could not keep the painting on show");
      return false;
    }
  }
  return true;
}

/* Hang queued painting `index`; it and the ones before it leave the queue and
 * come round again later (queue_repeat). Returns whether it is on show now. */
static bool queue_show(int index) {
  /* all[0]: the painting on show now, if it is kept to come round again;
   * then the ones that leave the queue (shown = all + 1). */
  QueuedArt all[QUEUE_SLOTS + 1];
  QueuedArt *shown = all + 1;
  int n = index + 1;
  memcpy(shown, s_queue.items, n * sizeof(QueuedArt));
  QueuedArt item = shown[index];
  queue_remove(0, n);
  queue_save();
  if (!s_art) {
    return false;
  }
  /* Keep the painting on show first: a slot that can't be read is only found
   * out after it has overwritten part of the bitmap. */
  save_art();
  uint8_t *data = gbitmap_get_data(s_art);
  size_t size = art_size();
  int kept = keep_shown_art(shown, n) ? 1 : 0;
  if (kept) {
    all[0] = (QueuedArt){ .id = s_art_id, .from = 0, .slot = (uint8_t)s_keep_slot };
  }
  for (size_t offset = 0, key = slot_key(item.slot); offset < size; offset += PERSIST_DATA_MAX_LENGTH, key++) {
    size_t len = size - offset < PERSIST_DATA_MAX_LENGTH ? size - offset : PERSIST_DATA_MAX_LENGTH;
    if (persist_read_data(key, data + offset, len) != (int)len) {
      /* Unreadable: show the painting we had again (or the time on black);
       * the phone sends a new one when it can. The broken one goes, the
       * ones skipped before it come round again. */
      APP_LOG(APP_LOG_LEVEL_WARNING, "queued painting unreadable at %u", (unsigned)offset);
      queue_repeat(shown, index);
      s_art_id = 0;
      s_art_ready = false;
      memset(data, 0xC0, size);
      restore_art();
      if (s_art_layer) {
        layer_mark_dirty(s_art_layer);
        layer_mark_dirty(s_text_layer);
      }
      return false;
    }
  }
  queue_repeat(all + 1 - kept, n + kept);
  s_expected = 0; /* replaces any painting still arriving */
  APP_LOG(APP_LOG_LEVEL_INFO, "hung queued painting %lu, %d queued", (unsigned long)item.id, s_queue.count);
  s_art_id = item.id;
  s_art_ready = true;
  s_art_unsaved = true;
  /* Keep it right away (once a period), so a restart can't bring back the
   * painting before it. */
  save_art();
  if (s_art_layer) {
    layer_mark_dirty(s_art_layer);
    layer_mark_dirty(s_text_layer);
  }
  return true;
}

/* Hang the latest queued painting that is due. Returns whether one was hung
 * (an unreadable one is dropped: the phone learns at the next Hello). */
static bool queue_advance(void) {
  time_t now = time(NULL);
  int due = -1;
  for (int i = 0; i < s_queue.count && s_queue.items[i].from <= now; i++) {
    due = i;
  }
  if (due < 0) {
    return false;
  }
  return queue_show(due);
}

static void queue_insert(uint32_t id, int32_t from, uint8_t slot, bool again) {
  int i = s_queue.count;
  while (i > 0 && s_queue.items[i - 1].from > from) {
    s_queue.items[i] = s_queue.items[i - 1];
    i--;
  }
  s_queue.items[i] = (QueuedArt){ .id = id, .from = from, .slot = slot, .again = again };
  s_queue.count++;
  queue_save();
}

/* Unpack a message of the painting being received into its storage slot. */
static bool store_packed(const Tuple *t, uint32_t offset, uint32_t count) {
  uint8_t piece[PERSIST_DATA_MAX_LENGTH];
  PackReader reader = { .data = t->value->data, .size = t->length };
  uint32_t key = slot_key(s_incoming.slot) + offset / PERSIST_DATA_MAX_LENGTH;
  for (uint32_t done = 0; done < count; key++) {
    uint32_t n = 0;
    while (n < sizeof(piece) && done < count) {
      piece[n++] = pack_next(&s_incoming.code, &reader);
      done++;
    }
    if (persist_write_data(key, piece, n) != (int)n) {
      return false;
    }
  }
  return true;
}

static void handle_queue(DictionaryIterator *iter) {
  Tuple *t;
  uint32_t total = art_size();

  /* The paintings the phone still wants queued; the rest go. */
  if ((t = dict_find(iter, MESSAGE_KEY_QueueKeep))) {
    uint32_t keep[QUEUE_MAX * 2];
    int n = t->length / sizeof(uint32_t);
    n = n > (int)ARRAY_LENGTH(keep) ? (int)ARRAY_LENGTH(keep) : n;
    memcpy(keep, t->value->data, n * sizeof(uint32_t));
    bool changed = false;
    for (int i = s_queue.count - 1; i >= 0; i--) {
      bool wanted = false;
      for (int k = 0; k < n; k++) {
        wanted = wanted || keep[k] == s_queue.items[i].id;
      }
      if (!wanted) {
        queue_remove(i, i + 1);
        changed = true;
      }
    }
    if (changed) {
      queue_save();
    }
  }

  if ((t = dict_find(iter, MESSAGE_KEY_QueueBegin))) {
    Tuple *id = dict_find(iter, MESSAGE_KEY_ArtId);
    Tuple *from = dict_find(iter, MESSAGE_KEY_QueueFrom);
    Tuple *every = dict_find(iter, MESSAGE_KEY_QueueEvery);
    s_incoming.slot = -1;
    bool usable = t->value->uint32 == total && id && from && id->value->uint32 != s_art_id;
    /* A new painting from the phone wins over one planned again by the watch:
     * the same one (its time may differ), or else the last one due. */
    int known = usable ? queue_find(id->value->uint32) : -1;
    if (known >= 0 && s_queue.items[known].again) {
      queue_remove(known, known + 1);
      queue_save();
    }
    for (int i = s_queue.count - 1; usable && queue_free_slot() < 0 && i >= 0; i--) {
      if (s_queue.items[i].again) {
        queue_remove(i, i + 1);
        queue_save();
      }
    }
    /* Not one we show or keep already. */
    if (usable && queue_find(id->value->uint32) < 0) {
      s_incoming.slot = queue_free_slot();
      s_incoming.id = id->value->uint32;
      s_incoming.from = from->value->int32;
      s_incoming.every = every && every->value->int32 > 0 && every->value->int32 <= EveryMonth
                           ? (uint8_t)every->value->int32 : EveryNone;
      s_incoming.size = total;
      s_incoming.next = 0;
      s_incoming.packed = read_code(iter, &s_incoming.code);
    }
    if (s_incoming.slot < 0) {
      APP_LOG(APP_LOG_LEVEL_WARNING, "not queueing painting (%lu bytes, %d queued)",
              (unsigned long)t->value->uint32, s_queue.count);
    }
  }

  /* Chunks come in order, PERSIST_DATA_MAX_LENGTH-aligned: straight to storage. */
  if ((t = dict_find(iter, MESSAGE_KEY_QueueChunk)) && s_incoming.slot >= 0) {
    Tuple *o = dict_find(iter, MESSAGE_KEY_ImgOffset);
    uint32_t offset = o ? o->value->uint32 : s_incoming.next;
    uint32_t len = t->length;
    if (offset < s_incoming.next) {
      /* Sent again: we have it. */
    } else if (offset != s_incoming.next || offset % PERSIST_DATA_MAX_LENGTH || offset + len > s_incoming.size) {
      APP_LOG(APP_LOG_LEVEL_WARNING, "queued painting: unexpected chunk at %lu", (unsigned long)offset);
      s_incoming.slot = -1;
    } else {
      uint32_t key = slot_key(s_incoming.slot) + offset / PERSIST_DATA_MAX_LENGTH;
      for (uint32_t done = 0; done < len; done += PERSIST_DATA_MAX_LENGTH, key++) {
        uint32_t n = len - done < PERSIST_DATA_MAX_LENGTH ? len - done : PERSIST_DATA_MAX_LENGTH;
        if (persist_write_data(key, t->value->data + done, n) != (int)n) {
          APP_LOG(APP_LOG_LEVEL_WARNING, "could not store the queued painting");
          s_incoming.slot = -1;
          return;
        }
      }
      s_incoming.next = offset + len;
    }
  }

  /* The same, packed: unpacked piece by piece, stored like the others. */
  if ((t = dict_find(iter, MESSAGE_KEY_QueuePacked)) && s_incoming.slot >= 0) {
    Tuple *o = dict_find(iter, MESSAGE_KEY_ImgOffset);
    uint32_t offset = o ? o->value->uint32 : s_incoming.next;
    if (offset >= s_incoming.next) {
      uint32_t count = s_incoming.packed && offset == s_incoming.next && offset % PERSIST_DATA_MAX_LENGTH == 0
                         ? packed_count(iter, t, &s_incoming.code, offset, s_incoming.size) : 0;
      if (!count) {
        APP_LOG(APP_LOG_LEVEL_WARNING, "queued painting: unexpected chunk at %lu", (unsigned long)offset);
        s_incoming.slot = -1;
      } else if (!store_packed(t, offset, count)) {
        APP_LOG(APP_LOG_LEVEL_WARNING, "could not store the queued painting");
        s_incoming.slot = -1;
      } else {
        s_incoming.next = offset + count;
      }
    }
  }

  if (dict_find(iter, MESSAGE_KEY_QueueEnd)) {
    Tuple *id = dict_find(iter, MESSAGE_KEY_ArtId);
    if (s_incoming.slot >= 0 && s_incoming.next == s_incoming.size && queue_find(s_incoming.id) < 0) {
      s_queue.every = s_incoming.every;
      queue_insert(s_incoming.id, s_incoming.from, s_incoming.slot, false);
      APP_LOG(APP_LOG_LEVEL_INFO, "queued painting %lu (due %ld), %d queued",
              (unsigned long)s_incoming.id, (long)s_incoming.from, s_queue.count);
    }
    s_incoming.slot = -1;
    /* Stored or not, the phone learns what we keep. */
    s_report_id = id ? id->value->uint32 : 0;
    s_report_tries = 0;
    send_queue_report();
  }

  /* The phone hangs a queued painting (e.g. its period began while we were
   * away from the watchface). */
  if ((t = dict_find(iter, MESSAGE_KEY_QueueShow))) {
    int i = queue_find(t->value->uint32);
    if (i >= 0) {
      queue_show(i);
    }
  }
}

/* ------------------------------------------------------------------ window */

static void window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  GRect bounds = layer_get_bounds(root);
  s_screen = bounds.size;

  s_art = gbitmap_create_blank(s_screen, GBitmapFormat8Bit);
  if (s_art) {
    s_stride = gbitmap_get_bytes_per_row(s_art);
    /* 0xC0 = opaque black (0b11RRGGBB). */
    memset(gbitmap_get_data(s_art), 0xC0,
           (size_t)s_stride * s_screen.h);
    restore_art();
  }
  queue_load();

  s_art_layer = layer_create(bounds);
  layer_set_update_proc(s_art_layer, art_update);
  layer_add_child(root, s_art_layer);

  s_text_layer = layer_create(bounds);
  layer_set_update_proc(s_text_layer, text_update);
  layer_add_child(root, s_text_layer);
}

static void window_unload(Window *window) {
  save_art();
  layer_destroy(s_text_layer);
  layer_destroy(s_art_layer);
  if (s_art) {
    gbitmap_destroy(s_art);
    s_art = NULL;
  }
}

static void init(void) {
  load_settings();
  load_fonts();

  s_window = window_create();
  window_set_background_color(s_window, GColorBlack);
  window_set_window_handlers(s_window, (WindowHandlers){
    .load = window_load,
    .unload = window_unload,
  });
  window_stack_push(s_window, false);
  /* Hang a painting sent ahead whose time came while the face wasn't running. */
  queue_advance();

  update_strings();
  tick_timer_service_subscribe(MINUTE_UNIT | DAY_UNIT, tick_handler);
  apply_tap_subscription();
  /* Opening the menu closes a watchface; coming back launches it again. */
  reveal();
#if PBL_API_EXISTS(unobstructed_area_service_subscribe)
  unobstructed_area_service_subscribe((UnobstructedAreaHandlers){
    .change = unobstructed_change,
    .did_change = NULL,
    .will_change = NULL,
  }, NULL);
#endif

  app_message_register_inbox_received(inbox_received);
  app_message_register_outbox_failed(outbox_failed);
  app_message_open(INBOX_SIZE, 256);
  send_hello(1);
}

static void deinit(void) {
  if (s_tap_subscribed) {
    accel_tap_service_unsubscribe();
#ifdef HAS_BACKLIGHT_SERVICE
    backlight_service_unsubscribe();
#endif
  }
  tick_timer_service_unsubscribe();
  app_message_deregister_callbacks();
  window_destroy(s_window);
}

int main(void) {
  init();
  app_event_loop();
  deinit();
}
