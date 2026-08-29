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

## Fixed since the first Live load, so rebuild before running the spike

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

## Now

**Stage 1 of `doc/PLAN.md`: the CORS spike. Built, not yet run.** It needs Live,
because the question is what a `file://` page inside CEF is allowed to do, and no
browser reproduces that.

The spike is a temporary window, `CORS spike`, opened from the `spike` button in
the device view. Its seven checks are in `tmp/spike/Spike.tsx`. They run in order
and each one needs what the one before it found.

Ask for the run as `doc/HANDOVER.md` describes: by check number, with the log the
`copy log` button puts on the clipboard.

| # | Check | What it settles |
|---|-------|-----------------|
| 1 | scrape `play.qobuz.com/login` and the bundle | whether the app id and the secrets can be got at all from the page (stage 3a) |
| 2 | `track/search` twice: `X-App-Id` HEADER, then `app_id` QUERY PARAM | a custom header forces a CORS PREFLIGHT and a query parameter does not, so these are two different answers |
| 3 | `user/login` | the token, and whether the account is eligible to stream |
| 4 | probe each scraped secret, then signed `track/getFileUrl` | that `sign.ts` signs correctly against the real server |
| 5 | `fetch` the media URL, `decodeAudioData` | the decisive one, plus open question 5 - what a decoded track costs |
| 6 | `<audio>` element on the same URL, through `createMediaElementSource` | the fallback, and whether it is TAINTED (a tainted node plays silence and looks like a bug in the graph) |
| 7 | `file://` by `fetch`, by `XHR`, and by `<audio>` | open question 3, which gates the LOCAL LIBRARY path as much as the Qobuz one |

Expected still broken at this stop: everything else. The deck window makes no
sound yet - nothing loads a file - and no parameter has been seen to move
anything.

When the answers are in, write them into `doc/ARCHITECTURE.md`, then DELETE the
spike: `tmp/spike/`, the `spike` window in `src/app/dj/surface.ts`, and the
`spike` button and `spikeWindow` in `src/app/dj/App.tsx`. They are marked
TEMPORARY at each site.

## Next

Stage 2: one local file playing through the track for five minutes with no
dropout. Check 5 already measures what a decoded track costs, so open question 5
should have a number before stage 2 starts rather than during it.

## Not verified

Everything about Live. Nothing in this repo has been loaded in Live yet. What is
currently claimed: the `.amxd` builds, the 10 unit tests pass, and the spike
window is embedded in the container (`dist/ui/dj/spike.html`).
