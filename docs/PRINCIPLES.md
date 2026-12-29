# Principles

These principles describe what NightWatch is and what it is not. Every change
must keep them. If a proposal breaks a principle or an anti-goal, it is
rejected. Its value does not change this. To change a principle, write a proposal that
changes this file, and log the result in [DECISIONS.md](DECISIONS.md).

## Principles

### P1. No server of our own

The phone and the settings page get paintings directly from the Rijksmuseum's
IIIF image server. Our part is static files on any static host. The slow work
runs ahead of time in the generator. See
[ARCHITECTURE.md](ARCHITECTURE.md).

### P2. Only public-domain and openly licensed works

The catalog contains only works marked public domain, CC0, CC BY or CC BY-SA.
The generator rejects every other license statement. If a work has no
statement, the generator accepts it only when its date is `PD_FALLBACK_YEAR`
or earlier.

### P3. The painting comes first

The time and the date are small and stay out of the way of the painting. The
user can hide them until a wrist flick. New features on the watch must not
cover the painting by default.

### P4. Made for each screen

Every painting is cropped for the exact screen of each supported watch:
basalt, chalk, emery and gabbro. A feature must work on all four, square and
round.

### P5. The watch does little work

Pebble apps have little RAM (64 KB on basalt). The phone decodes, tones,
dithers and frames the painting, and it sends pixels in the order and the
colors of the watch's own bitmap. The watch unpacks the pixels, stores the
bitmap and draws the time.

### P6. The watch is never left black

If the network, the site or the Rijksmuseum is not available, the watch keeps
the current painting. To show the current painting, the watch needs no
network.

### P7. Polite to the Rijksmuseum

The generator sends about one request per second, backs off on errors and
does again only the work that changed. The phone requests one crop at a time,
at the exact screen size.

### P8. A new catalog needs no new app

The catalog is not part of the `.pbw`. A new catalog is published with the
site, and the phone uses it the next time that it picks a painting.

### P9. The preview shows what the watch shows

The settings page and the phone use the same code (`catalog.js`, `render.js`,
`settings.js`, `looks.js`). The preview on the page is the same image that the
watch will show.

### P10. English and Dutch

All text on the settings page is in English and Dutch.

## Anti-goals

NightWatch does not do these things:

- A backend service, a database or user accounts of our own.
- Works that are in copyright, or works with a license that is not in P2.
- Black-and-white Pebbles (aplite, diorite). Only the color watches are
  supported.
- Decoding images on the watch. This is about image formats such as PNG and
  JPEG, not about unpacking pixels (P5).
- Branding or text that suggests that the Rijksmuseum made or endorses
  NightWatch.
