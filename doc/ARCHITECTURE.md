# ARCHITECTURE.md - how it actually works

What has shipped and how. Implementation detail lives here; what a user can
observe lives in `README.md`; what is still to build lives in `doc/PLAN.md`.

Facts about Max and Live that are true of the LIBRARY rather than of this device
belong upstream in `../m4l-jweb/doc/MAX-FACTS.md`. Put them there, not here.

## The two pages

The device has two pages, and they are two Chromium contexts with nothing in
common but Max messages.

```
  DEVICE VIEW  (src/app/dj/App.tsx)          DECK WINDOW  (src/app/dj/Deck.tsx)
  [jweb], ~169 px tall, no sound             [jweb~], floating, MAKES THE SOUND

  live.* objects -> this page                AudioContext -> L/R outlets -> track
        |                                             ^
        +--- sendToWindow("deck", ...) ---------------+
```

Max wires the generated `live.*` objects to the DEVICE VIEW. The deck window is a
second page Max never wired to them, so it cannot read a Live parameter. The
device view therefore acts as the parameter hub: `useSurface()` gives it the whole
bag, and an effect forwards each change as `dj_param` with a JSON payload.

That indirection is what makes a Push encoder work without the audio page knowing
Push exists.

**The way BACK is not free.** `sendToWindow` is a library path; the reverse is
not. A window page's `outlet()` is tagged `window <id> <selector> ...` by the
subpatcher, the packaged wrapper answers the selectors it knows and hands the rest
to the device's own `onWindowMessage()`. With no such hook the deck window's
reports do not fall silent, they fall on the floor and say so - measured in Live,
20 lines a second of `m4l-jweb: window deck sent unhandled 'dj_position'`, which
is the playhead never arriving AND the Max console being unusable for anything
else. `wrapper/device.ts` forwards `dj_position`, `dj_loaded` and `dj_failed` to
the device view and swallows `[jweb]`'s own page-load chatter.

## Why the audio is in a window and not a chain

An audio chain in m4l-jweb is MSP: real DSP in the signal path, fast, and unable
to decode a FLAC or hold a beatgrid. The mixer needs sample access, so the audio
has to be made in JavaScript, which means a page, which means `[jweb~]`.

`[jweb~]` has audio OUT and no audio IN. Nothing on the track can be fed into the
page. That is why the device is an audio effect with a `passthrough` chain:
whatever is already on the track goes past untouched, and the mix is ADDED to it.

## Why one window holds both decks

Two sounding windows would be two `AudioContext`s in two Chromium contexts with no
shared memory. A crossfader across them could only be built from two `[jweb~]`
objects and MSP gain, and neither page could draw the other's waveform (mirroring
one page's canvas into another means shipping encoded frames as messages).

So: one page, one context, both decks, and the crossfader is a `GainNode` pair.

## The signal path in the page

```
source -> trim -> lo -> mid -> hi -> filter -> fader -> master -> destination
```

- `trim`, `master`: dB, converted with `10 ** (db / 20)`, with -60 dB treated as
  silence so a killed channel is actually silent.
- `lo` / `mid` / `hi`: lowshelf at 200 Hz, peaking at 1 kHz (Q 0.8), highshelf at
  4 kHz. Shelves and a bell rather than a crossover: a DJ EQ has to be flat at 0
  dB and killable at the bottom, and a Linkwitz-Riley crossover is neither for
  free.
- `filter`: ONE bipolar knob. Below centre a lowpass sweeps down from 20 kHz,
  above centre a highpass sweeps up from 20 Hz, and a dead band around centre
  switches the biquad to `allpass` - a lowpass parked at Nyquist still colours the
  top end.
- `fader`: constant-power crossfade, `cos`/`sin` over the half sweep. Linear would
  put two uncorrelated tracks 3 dB down at the midpoint of every transition.

Pitch is in SEMITONES on the parameter and a ratio on the node
(`2 ** (st / 12)`). The parameter carries the unit Live can print and a musician
can reason about; the conversion is one line in `audio.ts`.

## Playhead

An `AudioBufferSourceNode` is single-use and cannot seek, so `Deck` keeps the
offset it started from and the `ctx.currentTime` it started at, and computes the
position. Seeking stops the node, moves the offset and starts a new one.

The playhead is REPORTED to the device view at 10 Hz rather than shared, because
the device view is a different context and cannot read the graph.

## The Qobuz client

Ported from `../qobuz-dj/qobuz_dj/qopy.py`.

`track/getFileUrl` and `favorite/getUserFavorites` are signed: md5 over a
concatenation of the endpoint's words, the call's parameters IN THE WEB PLAYER'S
ORDER, the request timestamp in seconds, and the app secret. The order is not
alphabetical and not the order the parameters are sent in. A wrong order is HTTP
400 with no indication which part was wrong, which is why `qobuz/sign.ts` is a
pure function with a pinned test.

Transport is injected (`HttpGet`) so that the CORS question (`doc/PLAN.md`, stage
1) is settled in one place rather than at every call site. md5 is injected for the
same reason, and it keeps `sign.ts` testable with no crypto.

**The md5 is a dependency, `js-md5`** (open question 2, closed). `crypto.subtle`
has no md5 at all, and a jweb page is a `file://` origin without a secure context,
so `crypto.subtle` is undefined there in any case. `__tests__/sign.test.ts` pins it
against node's own `createHash("md5")` on a real signing payload and on non-ASCII
input - a hand-rolled md5 usually gets UTF-8 wrong, and a subtly wrong hash comes
back as an HTTP 400 that is indistinguishable from a signing-order bug.

The file URL is signed and short-lived, so it is resolved at load time, not at
search time.

## CORS: Qobuz refuses the page, and the page is otherwise fine

Measured in Live on Windows 11, 2026-08-28, from the jweb spike window.
`location.origin` inside `[jweb]` reads `file://`, which is a `null` Origin to
every remote host.

    api.github.com/meta         200, type=cors      <- ACAO: *, so it succeeds
    play.qobuz.com, no-cors     resolved, opaque    <- the request WAS sent
    www.qobuz.com, XHR          readyState 4, status 0
    play.qobuz.com, cors        TypeError: Failed to fetch

**It is a CORS refusal, not a wall around the page.** That distinction is the
whole value of the measurement and neither error string carries it: "Failed to
fetch" is identical whether the request was blocked before sending or the response
was withheld after arriving. The `no-cors` probe resolving OPAQUE proves the
request left the machine; XHR reaching readyState 4 with status 0 proves a
response came back and was withheld. A control host that answers
`Access-Control-Allow-Origin: *` returns 200 from the same page in the same
session, so fetch, DNS and TLS all work.

So `qobuz/client.ts` does NOT get the page's `fetch` as its `HttpGet`, and no
header, `mode` or credentials setting changes that - the web player is same-origin
and Qobuz never had a reason to send an ACAO. The transport is Max: `[maxurl]` is
libcurl and has no origin at all.

`Access-Control-Allow-Origin` is not a CORS-safelisted response header, so
`r.headers.get("access-control-allow-origin")` returns null even on a request that
SUCCEEDED. Never read the answer off that header; read it off whether the fetch
resolved.

## Measurements

Nothing about audio has been measured in Live yet. When something is, it goes here
with the number: the latency that stopped the underruns, the memory a decoded FLAC
costs, the BPM the detector found against Live's own warp analysis.
