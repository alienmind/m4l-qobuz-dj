# DRAWER_OF_FAILED_IDEAS.md

Approaches that were tried and did not work, with the reason. A failure recorded
here is worth as much as a feature: it is what stops the same spike being run
twice.

Entries are added when something is MEASURED to fail, not when it is guessed at.

---

## Spotify as the source

Rejected before any code. Four independent blockers, any one of them fatal:

1. Spotify's Developer Policy forbids using the catalog to segue, mix, re-mix or
   overlap Spotify content with any other audio, including other Spotify content.
   DJ mixing is the named prohibition.
2. The Web Playback SDK never exposes audio to an `AudioContext`. The DRM path is
   opaque to Web Audio, so there is no waveform, no beatgrid, no EQ, no filter and
   no true crossfade - only play, pause, seek, volume and next.
3. `[jweb]` is CEF and almost certainly ships no Widevine CDM. Spotify explicitly
   does not support Electron for the same reason, so the page would likely not
   play at all.
4. Spotify Connect allows one active playback device per account. Two decks would
   need two accounts, which is a dead end even if the first three vanished.

Qobuz's `track/getFileUrl` returns a plain signed HTTPS URL to a FLAC or MP3, with
none of that in the way. That is why this project exists at all.

---

## Two sounding windows, one per deck

Rejected on the architecture rather than by measurement, and recorded here so it
is not re-proposed.

Two `window({ audio: true })` pages are two Chromium contexts: no shared memory,
no shared `AudioContext`, no way to sum them inside a page. A crossfader across
them could only be built from two `[jweb~]` objects and MSP gain, which puts the
mix outside the page that is drawing it, and neither page could ever draw the
other deck's waveform - mirroring one page's canvas into another means shipping
encoded frames as messages, at the cost of a synchronous GPU read.

One page, one context, both decks.
