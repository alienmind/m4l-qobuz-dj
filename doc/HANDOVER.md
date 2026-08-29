# Handover prompt

Paste this to the next agent starting work in this repo.

---

You are working in `c:\Users\jaime\src\m4l-qobuz-dj`, a new repo that builds
`alienmind-qobuz-dj`: a two-deck DJ mixer as a Max for Live device. The audio is
made in a `[jweb~]` page with Web Audio and summed into the track; every
performance control is a real Live parameter, so it automates, MIDI-maps and
reaches Push.

**Read first, in this order:** `CLAUDE.md` (house rules, and they are binding),
`doc/PLAN.md` (the staged plan, with gates), `doc/TODO.md` (where it actually is),
`doc/ARCHITECTURE.md` (how the pieces fit).

**Also read `../m4l-jweb/CLAUDE.md`.** It is the library this device is built on
and its rules apply here unchanged. When one of them bites, the evidence is in
`../m4l-jweb/doc/MAX-FACTS.md`. `../m4l-gugelhupf` is a working consumer of the
same library and the best example of every pattern here - a sounding window, a
site in a window, sliders landing on native dials.

## State of the repo

Scaffolded from `m4l-jweb init` and then shaped. `pnpm install`, `pnpm test` (8
tests) and `pnpm build` (emits `alienmind-qobuz-dj.amxd`) all pass on Windows.

**Nothing has been loaded in Live.** Nothing about audio, latency or Push is
verified. Do not describe any of it as working.

What exists:

- `src/app/dj/surface.ts` - the full parameter surface: crossfader, master, sync,
  and per deck gain, 3-band EQ, bipolar filter, pitch, play, cue, loop. Three Push
  banks, a native panel, two state slots, and the sounding `deck` window.
- `src/app/dj/App.tsx` - the device view. Makes no sound; forwards every parameter
  to the deck window, because Max wires the `live.*` objects to this page and not
  to the window.
- `src/app/dj/Deck.tsx` - the deck window page, compiled to `[jweb~]`. The only
  page that makes sound.
- `src/app/dj/audio.ts` - the audio graph (`Deck`, `Mixer`), framework-free and
  unit-tested: constant-power crossfade, dB conversion, semitone-to-rate, the
  bipolar filter, a playhead that survives seeking.
- `src/app/dj/qobuz/` - `sign.ts` (the request signature, ported from
  `../qobuz-dj/qobuz_dj/qopy.py`, pure and pinned by tests) and `client.ts` (the
  API, with transport and md5 injected).

## Your first task

**Stage 1 of `doc/PLAN.md`: the CORS spike.** Do not start anything else first.
The result decides whether the Qobuz client uses the page's `fetch` or routes
every request through Max's `[maxurl]`, and building the UI first would hide that.

Three questions, answered from inside a real jweb page, with the work in `tmp/`
and deleted afterwards:

1. Does `https://www.qobuz.com/api.json/0.2/...` return an
   `Access-Control-Allow-Origin` a `null` origin satisfies?
2. Does a signed `getFileUrl` result? And does `decodeAudioData` on its bytes
   succeed, or throw?
3. Can a jweb page `fetch()` a `file://` URL at all, or does CEF block it?

Write the answers into `doc/ARCHITECTURE.md`, update `doc/TODO.md`, then go to
stage 2.

## Things that will cost you time if you skip them

- **`[jweb~]` has audio OUT and no audio IN.** Nothing in Live can be fed into the
  deck window.
- **The two pages share nothing.** No globals, no memory, no AudioContext. They
  talk through Max (`sendToWindow`) or a state slot.
- **One AudioContext, both decks, one window.** A second sounding window cannot be
  summed with the first inside the page. See
  `doc/DRAWER_OF_FAILED_IDEAS.md`.
- **A parameter may appear in one Push bank only.** `defineSurface` refuses a
  repeat at build time.
- **Do not write an md5 by hand.** A subtly wrong one fails as an HTTP 400 that
  looks exactly like a signing-order bug. Add a dependency (`doc/PLAN.md`, 3b).
- **Memory is the unmeasured risk.** A decoded 10-minute FLAC is roughly 210 MB in
  the AudioContext, and there are two decks. Measure it at stage 2; it may force
  streaming decode instead of whole-file `decodeAudioData`, which would change
  `audio.ts` substantially.

## Rules you must not break

- **Never commit to `main`, never start a branch, never open or merge a PR unless
  the maintainer asks.** Green CI is a precondition for asking, not permission.
- **No credentials anywhere in the repo.** The Qobuz app id and secret are scraped
  client-side at runtime, as `../qobuz-dj` does, and the auth token lives in a Live
  state slot on the user's machine.
- **Plain ASCII punctuation, no LLM tells.** `CLAUDE.md` has the full list.
- **Say what you verified and how.** The build and the unit tests prove a lot; they
  prove nothing about Live. When you need a test in Live, ask for it as a numbered
  table (`CLAUDE.md`, "Asking for a test in Live").
- **Scratch work in `tmp/`, deleted once its answer is written down.**
