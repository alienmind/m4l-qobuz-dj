# m4l-qobuz-dj

**A two-deck DJ mixer as a Max for Live device.** Two decks, a crossfader,
per-deck EQ, filter and pitch - all of it on real Live parameters, so it
automates, MIDI-maps and lands on Push.

> **v0.1.0, scaffold.** The repo builds and its unit tests pass. Nothing has been
> loaded in Live yet. See `doc/PLAN.md` for what is being built and `doc/TODO.md`
> for where it actually is.

## What it is

The audio is made in a web page - decoded, EQ'd, filtered and crossfaded with Web
Audio - and that page's output is summed into the track. The device is an audio
effect with a passthrough chain, so it can sit on any track, including Master,
without touching what is already there.

The controls are Live parameters rather than only pixels, which is what makes the
whole thing playable: an encoder on Push, an automation lane, a mapped MIDI
controller and the on-screen fader are all the same value.

## Why Qobuz and not Spotify

Qobuz hands over a plain, signed HTTPS URL to a FLAC or MP3. The browser decodes
it, so the samples are there to work with.

Spotify's audio never reaches an `AudioContext` - the DRM path is opaque to Web
Audio - so on Spotify there is no waveform, no beatgrid, no EQ and no real
crossfade, only play, pause, seek and volume. Their developer terms also forbid
mixing outright. The reasoning is written up in `doc/DRAWER_OF_FAILED_IDEAS.md`.

## Planned shape

| | Status |
|---|---|
| One local file playing through the track | planned, stage 2 |
| Qobuz search and load | planned, stage 3 |
| Two decks, crossfader, EQ, filter | planned, stage 4 |
| Push encoders and banks | declared, untested on hardware |
| Waveform, beatgrid, sync | planned, stage 6 |
| Library browser | planned, stage 7 |

## Building

Requires the sibling checkout `../m4l-jweb` (the library this is built on) and,
for the crate-building workflow, `../qobuz-dj`.

```bash
pnpm install
pnpm dev             # the device view in a browser, with a mocked Live beside it
pnpm build           # the .amxd, with no Max installed
pnpm install:device  # into Ableton's User Library
pnpm test
```

## A note on what a subscription covers

A Qobuz subscription covers personal listening. DJing in public is a performance
licence that no streaming subscription includes, and Qobuz's API is not licensed
for it either.

So the primary workflow here is files you already have: pull them at home with
[`qobuz-dj`](../qobuz-dj), play them at the venue. No network at performance time,
and no signed URL expiring in the middle of a mix.
