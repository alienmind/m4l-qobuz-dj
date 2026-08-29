# PLAN.md - a two-deck DJ mixer as a Max for Live device

The device is `alienmind-qobuz-dj`: two decks, a crossfader, per-deck EQ, filter
and pitch, all of it on Live parameters so it reaches automation, MIDI mapping and
Push. The sound is made in a `[jweb~]` page and summed into the track.

This document is the implementation plan, staged. Each stage has a **gate**: a
thing that must be true before the next one starts. The gates are the point - most
of the risk in this project is concentrated in stages 1 and 3, and building the UI
first would hide it.

---

## Why this is possible at all

`track/getFileUrl` returns a plain, signed HTTPS URL to a FLAC or MP3 file. No
Widevine, no EME, no CDM. Chromium decodes both natively, so `decodeAudioData`
gives back an `AudioBuffer` and every DJ primitive is an ordinary Web Audio node.

That one fact is the whole project. Spotify's Web Playback SDK never exposes audio
to an `AudioContext` - the DRM path is opaque to Web Audio - so on Spotify there
is no waveform, no beatgrid, no EQ, no filter and no true crossfade, only
play/pause/seek/volume. Qobuz has none of that in the way.

The second fact that makes it a *device* rather than a web page:
`window({ audio: true })` in m4l-jweb compiles a page to `[jweb~]`, whose L/R
outlets are summed into the device's signal path. The page's `AudioContext` output
IS the track.

---

## THE SPLIT: a player that needs nothing, and a helper that does the thinking

**The Max for Live device must work with a folder of MP3s and nothing else.** No
browser, no Qobuz account, no network. Load a local track, cue it, mix it, perform it
from Push. That is the product, and it is what has to be reliable at 2 a.m. in a room
full of people.

**The web half is an OPTIONAL companion**, and everything that is slow, clever or
online lives there:

| The device (required) | The web helper (optional) |
|---|---|
| Play a local file on two decks | Browse and search the Qobuz catalogue |
| EQ, filter, trim, pitch, crossfade | Download into the local library |
| Cue points, loops, transport | **Analyse**: BPM, first downbeat, cue points, peaks |
| Push: pads, jog wheel, touch strip | Maintain the local database of tracks and their metadata |
| Read the analysis it was given | Suggest what mixes well with what |

The seam between them is **a local database the helper writes and the device reads.**
Analysis happens once, offline, in a browser that can take its time - not in the middle
of a set on the audio thread. The device loads a track and finds its BPM, its downbeat
and its cue points already computed; if it does not, it plays the track anyway with
whatever it can work out cheaply, and the helper is what fills the gap later.

**Why this split and not the obvious one.** Three reasons, in order of weight:

1. **Reliability.** A DJ device whose crossfader depends on Chromium being alive is a
   device that fails in front of an audience. Everything on the performance path should
   be Max objects and `[js]`.
2. **Memory.** A decoded 10-minute FLAC is ~210 MB in an AudioContext, and two decks
   plus a preload is over half a gigabyte inside Chromium inside Live (open question 5).
   `[buffer~]` reading from disk has no such problem, and MSP does EQ, filter and pitch
   natively.
3. **It may be the only way onto Push 3 Standalone**, which runs a subset of Max for
   Live that an embedded Chromium is unlikely to be in. **Unverified** - a reason to
   like the shape, not a requirement to design around.

This is the same seam `../m4l-jweb`'s TODO item 3 calls a **headless target**: interfaces
declared in TypeScript, built to `[js]` and a patcher with no `[jweb]` at all. This
device is the first real argument for it. Until that target exists the web half can stay
where it is - the split above is about **what depends on what**, and that is a decision
to make now, before stage 2 hard-wires a decoded buffer into the performance path.

---

## What ships first

**v0.1 is a local-library DJ mixer.** Files on disk, decoded and mixed in the
page. It is the whole DJ feature set, it needs no network at performance time, and
it cannot be broken by a signed URL expiring mid-set.

**Qobuz search and load is v0.2, and it is a crate-building tool, not a
performance tool.** The reasons are in `CLAUDE.md` under "Legal ground rules": a
subscription covers personal listening, and the clean workflow is the one
`../qobuz-dj` already implements - pull the tracks at home, play the files at the
venue.

The architecture supports both from stage 1 because a deck takes a URL and does
not care whether it is `file://` or `https://`.

---

## Stage 1 - the CORS spike

**The one question that changes the shape of everything downstream.**

A jweb page loads from a `file://` origin (`m4l-jweb/doc/MAX-FACTS.md:626`), so it
is a `null` origin to every Qobuz host. Two sub-questions:

1. Does `https://www.qobuz.com/api.json/0.2/` send
   `Access-Control-Allow-Origin` that a `null` origin satisfies? The web player is
   same-origin, so it never needed to.
2. Does the signed media URL? An `<audio>` element does not need CORS, but
   `fetch` + `decodeAudioData` does, and so does `createMediaElementSource` - a
   cross-origin element without ACAO taints the node and plays **silence**, which
   looks exactly like a bug in the graph.

### How to run it

Build a throwaway device from the `hello-window` shape in `../m4l-jweb`, or add a
temporary button to `Deck.tsx`, and from inside the jweb page:

```js
// In tmp/, deleted once the answer is in doc/ARCHITECTURE.md.
const r = await fetch("https://www.qobuz.com/api.json/0.2/track/search?query=test&limit=1", {
  headers: { "X-App-Id": APP_ID },
});
console.log(r.status, r.headers.get("access-control-allow-origin"));
```

Then the same against a signed file URL, and then the decisive one:

```js
const buf = await (await fetch(fileUrl)).arrayBuffer();
const ctx = new AudioContext();
console.log((await ctx.decodeAudioData(buf)).duration); // a number, or a CORS throw
```

### The two outcomes

| Result | What ships |
|---|---|
| ACAO permits `null` | `qobuz/client.ts` takes the page's `fetch` as its `HttpGet`. Audio is fetched and decoded directly. |
| It does not | Every request goes through Max instead: `fetchToFile(url, tmpPath)` (libcurl, `[maxurl]`, no CORS at all), then the page reads the local file. JSON to a temp file and read back; audio to a real file and decoded from `file://`. |

The fallback is not a workaround, it is the same shape the local-library path
already has, so it costs a helper rather than a redesign. `qobuz/client.ts`
already injects `HttpGet` precisely so this decision does not reach the callers.

**A second question the fallback raises, and it must be answered in the same
spike:** can the page `fetch()` a `file://` URL at all, or does CEF block it? If
it does, the bytes have to arrive some other way, and that is a finding worth
writing up before any of stage 3 is built.

**GATE: the answer, written into `doc/ARCHITECTURE.md`, and `tmp/` emptied.**

---

## Stage 2 - one deck, one file, into the track

No Qobuz. A hardcoded local WAV, or a file picked in the window.

- `audio.ts` already has `Deck` and `Mixer`. Wire `Deck.tsx` to load a file and
  play it.
- Prove the chain that matters: page `AudioContext` -> `[jweb~]` -> the track's
  signal path -> Live's meters.
- Watch for underruns. `latency: 66` in `surface.ts` is the value gugelhupf
  measured after the object default (~21 ms at 48 kHz) underran a sustained tone
  within 30 seconds. If a long track still glitches, that number is the first
  thing to move, and the result belongs in `doc/ARCHITECTURE.md`.

Live test to ask for:

| # | Do this | Should happen |
|---|---------|---------------|
| 1 | Drop the device on an audio track, open the deck window, load a WAV, press play | Sound on the track, meters moving |
| 2 | Close the window | Sound continues |
| 3 | Let it run five minutes | No dropouts, no drift in the playhead readout |

**GATE: a file plays through the track for five minutes with no dropout.**

---

## Stage 3 - the Qobuz client

Port `../qobuz-dj/qobuz_dj/qopy.py`. It is about 200 lines of TypeScript.

### 3a - credentials

`bundle.py` scrapes the app id and the secrets from the public web player bundle.
Same approach here, and the same rule: **nothing is hardcoded and nothing is
committed.** The scrape runs on the user's machine, against the user's session,
and its result goes into the `session` state slot in `surface.ts`.

If the scrape is CORS-blocked from the page, it is the same fallback as stage 1:
pull the bundle with `fetchToFile` and regex it in the page.

### 3b - signing

Already written and tested (`qobuz/sign.ts`, `__tests__/sign.test.ts`). The field
order is not alphabetical and not the order the parameters are sent in - it is the
web player's order, and any other order returns HTTP 400 with no hint which part
was wrong. That is why the payload builder is a pure function with a pinned test.

**md5 is still missing.** `crypto.subtle` does not implement it. Two options,
decide and record it:

- add a dependency (`js-md5` or equivalent) and inject it as the client's `Md5`;
- vendor a known implementation under `src/app/dj/qobuz/`.

Prefer the dependency. Do not write one by hand - a subtly wrong md5 fails as an
HTTP 400 that looks like a signing-order bug.

### 3c - the calls

`user/login`, `track/search`, `album/get`, `favorite/getUserFavorites`,
`track/getFileUrl`. Only the last two are signed.

**Resolve `getFileUrl` at LOAD time, never at search time.** The URL is signed and
short-lived; a set opened at home and played four hours later would otherwise hand
a deck a URL that expired in between, and the failure lands mid-mix instead of at
the moment the user clicked.

**GATE: a track id resolves to a file URL, and stage 2's deck plays it.**

---

## Stage 4 - the second deck, the crossfader, the mixer

`audio.ts` already has the graph:

```
source -> trim -> lo -> mid -> hi -> filter -> fader -> master -> destination
```

What stage 4 adds on top of what is scaffolded:

- **Cue points.** Edge-triggered, not level-triggered: Live re-sends a parameter's
  value on load, so a level-triggered cue fires on every set open. Track the
  previous value and act on the rising edge only.
- **Loops.** In/out in seconds, applied by scheduling `source.loopStart` /
  `loopEnd` - a buffer source loops natively, so this is cheap.
- **Hot cues**, persisted into the `decks` state slot, which saves with the set.

The parameters, banks and native panel for all of this are already declared in
`surface.ts`.

**GATE: two tracks play together, the crossfader moves between them with no dip
in the middle, and each deck's EQ kills its band.**

---

## Stage 5 - Push

Two halves, and only the first is done by declaration.

### 5a - the encoders, which already work

`surface.ts` declares the banks and the build writes them into the patcher's
`parameterbanks` registry, so a Push page turn lands on the group with no code at all.

**One change to make here**, from the Push takeover spike in `../m4l-jweb`
(`../m4l-jweb/doc/PUSH-USECASES.md`, use case 2): the performance bank should be **four and four**,
EQ and filter for both decks on one page -

```ts
{ name: "DJ", params: ["hiA", "midA", "loA", "filterA", "hiB", "midB", "loB", "filterB"] }
```

- because a transition needs both decks under the fingers and a page turn mid-blend is
a dropped mix. `gain`, `pitch`, `master` and `sync` move to a second bank. The current
Mix / Deck A / Deck B split reads well on paper and fights the hands.

The encoders stay **Live parameters**, deliberately and permanently. They are
grabbable - measured - and grabbing one costs it automation, MIDI mapping and its
automation lane, which is everything the parameter path exists for.

What is still left is checking the labels on hardware. `short` is at most 8 characters
and Push truncates rather than complains, and a parameter with no `unit` prints a float
as an INTEGER - a `-1..1` crossfader reads "0" or "1" unless it carries a `format`.
Both are declared; both need to be looked at.

| # | Do this | Should happen |
|---|---------|---------------|
| 1 | Select the track on Push, turn encoder 1 | Deck A's Hi moves, and the mix follows |
| 2 | Turn encoder 5 | Deck B's Hi, on the SAME page |
| 3 | Record automation on the crossfader, play it back | The mix moves on its own |

### 5b - the surface takeover, which is NOT done and is CONDITIONAL

The pads, the jog wheel and the touch strip are reachable from a device through Live's
control-surface API - `get_control` / `grab_control` / `send_value` and a `live.observer`
on the control's `value`. That mechanism is now measured on a Push 3 and written up in
`../m4l-jweb/doc/MAX-FACTS.md`, "Grabbing a Push control". The layout below is
`../m4l-jweb/doc/PUSH-USECASES.md`, use case 2.

```
 7  1 1 1 1   2 2 2 2      the pads: two 4x4 tiles, a numeral each.
 .  1 1 1 1   2 2 2 2      The SELECTED deck lit in its colour, the other dimmed.
 0  1 1 1 1   2 2 2 2      Tap a half to select that deck.

    [ - - - - touch strip - - - - ]   the crossfader. Writes `xfader`.
    ( jogwheel )                      scrubs / nudges the SELECTED deck
    [ 8 encoders: 4 for A, 4 for B ]  EQ and filter, as parameters (5a)
```

Thirty-two pads to hold one bit of state is extravagant and it is the right trade: the
numerals are legible across a dark room, which two small pads would not be, and there
is ONE jog wheel for TWO decks so the wheel is ambiguous without them. The layout and
the hardware explain each other.

**Everything in 5b is conditional on a spike that has not run.** `push-probe` in
`../m4l-jweb` can grab any control by name and dump what its `value` carries. Two
questions:

| # | Question | If it fails |
|---|---|---|
| J1 | Does `Jogwheel` emit a continuous stream under a grab - a delta, or an absolute position? | **5b dies.** There is no other continuous rotary on the hardware, and a deck without a platter is a playlist. |
| J2 | Does `Touch_Strip_Control` emit a continuous position, and at what resolution? | The crossfader falls back to its encoder. 5b survives, poorer. Under ~64 steps it reads as a stepped fader and is worse than the on-screen one. |

**Do not start 5b before those are answered.** Ask `../m4l-jweb` for the result; the
probe is already built and the run is four button presses.

Three constraints that come with the takeover, all measured, none negotiable:

- **Grabbing the pads takes them off the note path.** No MIDI notes, no MPE, until
  released. Free for a DJ device, which never wanted to be played as an instrument -
  but it means the pads cannot double as a sampler.
- **A rejected call reports nothing.** `LiveAPI.call` and `[live.object]` both return
  normally when Live refuses; the failure appears only in the Max console. A grab is
  verified by looking at the hardware.
- **The first frame after a grab is lost** - Live repaints the matrix as it hands it
  over. Defer the first paint, or the surface comes up blank and stays blank.

**GATE: a full transition performed from Push alone, laptop screen untouched.** That
was always the gate for stage 5 and it is unchanged; 5a alone can nearly meet it, and
5b is what makes it comfortable.

---

## Stage 6 - beatgrid, waveform, sync

The first stage that is analysis rather than plumbing.

- **Peaks** for the waveform: downsample the decoded buffer to min/max pairs per
  pixel column, once, at load. Do it in a Worker - `../m4l-jweb` forbids
  `[node.script]`, and a Worker inside jweb is the sanctioned place for pure
  computation.
- **BPM and the first downbeat**: onset detection over an `OfflineAudioContext`
  render, autocorrelated for the tempo. Store the result in the `decks` state slot
  so it is computed once per track, not once per load.
- **Sync**: set deck B's rate from the tempo ratio and nudge its phase to align
  downbeats. Note this rides on top of the `pitch` parameter, so decide - and
  write down - whether sync WRITES the pitch parameter (visible, automatable,
  fights the user) or applies a hidden multiplier (invisible, does not fight).

**GATE: a track loads, its waveform draws, and its detected BPM matches what
Live's own warp analysis says for the same file.**

---

## Stage 7 - the library browser

The device view is a fixed ~169 px tall and does not scroll, so the browser lives
in the deck window.

Read the local library the way `../qobuz-dj sz` leaves it: `NN - Artist - Title
(Year)` folders with a companion `.m3u`. That naming is already a usable index, so
the first version parses filenames rather than reading tags.

Qobuz search goes in the same pane, with one rule from `CLAUDE.md`: it downloads
into the library, it does not stream into a deck during a set.

---

## Open questions, to be answered rather than guessed

1. **CORS.** Stage 1. Everything else waits on it.
2. ~~**md5.** Dependency or vendored. Stage 3b.~~ ANSWERED: the dependency,
   `js-md5`, pinned against node's `createHash` in `__tests__/sign.test.ts`. See
   `doc/ARCHITECTURE.md`, "The Qobuz client".
3. **`file://` fetch inside CEF.** Whether the page can read a local file at all
   determines both the fallback path and the whole local-library story.
4. **Underruns at 66 ms.** Continuous playback of a long decoded buffer is a
   different load from gugelhupf's short pattern renders. If 66 ms is not enough,
   there is nowhere above it to go - jweb clamps at three times the minimum - and
   the answer becomes buffering strategy, not latency.
5. **Memory.** A decoded 10-minute FLAC at 44.1 kHz stereo float32 is about 210
   MB in the AudioContext. Two decks plus the next track preloaded is over half a
   gigabyte inside a Chromium context inside Live. This needs measuring early -
   possibly at stage 2 - and the answer may be streaming decode rather than
   whole-file `decodeAudioData`, which would change `audio.ts` substantially.

6. **`Jogwheel` and `Touch_Strip_Control` under a grab.** Stage 5b, and the whole
   surface takeover rests on the first of them. Both are one button press in
   `../m4l-jweb`'s `push-probe`; neither has been pressed. See the table in 5b.

Question 5 is the one most likely to force a redesign, and it is cheap to measure
at stage 2. Measure it there.

Question 6 is the cheapest of the six and gates the most visible stage, so it is worth
asking early even though stage 5 is late - a "no" turns 5b from work into a paragraph.
