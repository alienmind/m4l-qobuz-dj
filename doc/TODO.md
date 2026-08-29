# TODO.md - the live ledger

What passed, what it measured, and the exact next test. Finished work is DELETED
from here rather than kept as a done-list; git history is the record of what
shipped.

## Blocked on the library

`pnpm build` fails at its FIRST step, `tsc -b`, and the error is not in this repo:

    ../m4l-jweb/packages/surface/src/index.ts(452,17): error TS2345:
    Property 'short' is missing in type '{ options: FocusPolicy[]; default: FocusPolicy; }'

`controlParams()` calls `menu({ options, default })` and `menu()` now requires
`short`. It is uncommitted work in progress in `../m4l-jweb` (`controls.ts` is
untracked there, `packages/surface/src/index.ts` modified), and `npx tsc -b` in
that repo fails the same way, so this is the library's own typecheck, not a
version skew here.

The two later build steps are unaffected - `node scripts/build-ui.mjs` then
`npx m4l-jweb build` still emit `dist/m4l-qobuz-dj/alienmind-qobuz-dj.amxd`, and
that is how the build under test was produced. `pnpm test` is green (10 tests).

## Now

**Stage 1 is answered for the API half and open for the audio half.**

The CORS question is settled and written up in `doc/ARCHITECTURE.md`: a `[jweb]`
page is a `file://` origin, Qobuz sends no ACAO that satisfies it, and the request
leaves the machine only to have Chromium withhold the response. So the transport is
Max.

**Built, unit-tested, NOT yet seen working in Live:**

- `src/app/dj/qobuz/transport.ts` - `createMaxHttp` (body as text, for the app-id
  scrape) and `createMaxTransport` (the `HttpGet` `client.ts` takes). 11 tests, both
  ends of the round trip driven directly, no Max and no network.
- `wrapper/device.ts` - the Max half. Drives `[maxurl]` with NO `filename_out`,
  which is what leaves the response dict's `body` populated, and answers the device
  view on outlet 0 or a window through its receive.
- `patcher/devices.mjs` - the `download` chain, which is what puts `[maxurl]` in the
  patcher.

The next Live run is checks 1 to 4 again, now through Max rather than the page's
fetch. What each one proves is unchanged; what changed is which client makes the
request.

| # | Check | Now proves |
|---|-------|------------|
| 1 | scrape `play.qobuz.com` | the round trip works at all, and the app id and secrets are reachable (stage 3a) |
| 2 | `track/search`, header and query param | preflight is a browser concept and `[maxurl]` is not a browser, so the header form should now work too |
| 3 | `user/login` | the token |
| 4 | probe each secret, then signed `getFileUrl` | that `sign.ts` signs correctly against the real server |

**Check 7 is still the load-bearing unknown, and it is unrelated to any of that.**
Whether the page can read a `file://` URL decides the AUDIO half: `[maxurl]` can
fetch a FLAC to disk, but only the page can decode one, and if the page cannot open
a local file then a deck cannot play a downloaded track OR a track from the user's
own library. That is v0.1. It needs one button press and a path to any local audio
file.

Checks 5 and 6 stay on the page's own `fetch` deliberately: they ask whether the
MEDIA host (a different host from the API) lets the page read bytes it can decode.
Max can always fetch those bytes; Max cannot decode them.

## Still to delete at the gate

`tmp/spike/`, the `spike` window in `src/app/dj/surface.ts` and the `spike` button
in `src/app/dj/App.tsx`. All three are marked TEMPORARY and are deliberately NOT
committed - the window's `entry` points into `tmp/`, so a fresh clone would not
build with them in. They exist only as local edits.

## Fixed since the first Live load
- **The deck window's reports were falling on the floor.** 20 lines a second of
  `window deck sent unhandled 'dj_position'` in the Max console. `sendToWindow`
  covers view -> window; the reverse needed a `wrapper/device.ts` with
  `onWindowMessage()`, which now forwards `dj_position`, `dj_loaded` and
  `dj_failed` and swallows `[jweb]`'s page-load chatter. See
  `doc/ARCHITECTURE.md`, "The two pages".

- **The device was on a MIDI track** (`m4l-jweb: this device is on a midi track`).
  Harmless for the spike, which only decodes and measures. NOT harmless for stage
  2: the sound is `[jweb~]` summed into an AUDIO path, so stage 2 has to be run on
  an audio track or there is nothing for the meters to show.

## Next

Stage 2: one local file playing through the track for five minutes with no
dropout. Check 5 already measures what a decoded track costs, so open question 5
should have a number before stage 2 starts rather than during it.

## Not verified

Everything about Live. Nothing in this repo has been loaded in Live yet. What is
currently claimed: the `.amxd` builds, the 10 unit tests pass, and the spike
window is embedded in the container (`dist/ui/dj/spike.html`).
