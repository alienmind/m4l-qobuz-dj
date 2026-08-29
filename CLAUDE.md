# CLAUDE.md - working rules for agents in this repo

This repo builds `alienmind-qobuz-dj`, a two-deck DJ mixer as a Max for Live
device, on top of the `m4l-jweb` library (its own repo, sibling checkout). Start
with `README.md`, then `doc/PLAN.md` for what is being built and in what order,
then `doc/ARCHITECTURE.md` for how the pieces fit.

This file is the house rules only - the things that are not derivable from the
code.

## Read the library's rules too

`../m4l-jweb/CLAUDE.md` is in force here. Everything it says about the wrapper,
the patcher, `[js]`'s ES5 interpreter, dead LiveAPI objects and Max's silent name
lookups applies to this repo unchanged, and the evidence behind each rule is in
`../m4l-jweb/doc/MAX-FACTS.md`. Do not re-derive a fact that is already written
down there; do add a new one there when this repo measures it.

The three that bite hardest here:

- **A `[jweb~]` page has audio OUT and no audio IN.** Nothing in Live can be fed
  into the deck window. If the mixer needs to know about sound it did not make,
  that arrives as messages from a `[peakamp~]` tap, at message rate.
- **Two pages are two Chromium contexts.** The device view and the deck window
  share no memory, no globals and no AudioContext. They talk through Max
  (`sendToWindow`) or through a state slot, and nothing else.
- **`set` on a `live.*` object silences its cords.** Never chain a parameter's
  consumers behind the parameter object.

## The two audio rules of this repo

1. **One AudioContext, in the deck window, for both decks.** A second sounding
   window cannot be summed with the first inside the page - they are separate
   contexts - so a crossfader across two of them would have to be built out of MSP
   gain, and neither could draw the other's waveform. If a feature seems to want a
   second audio window, it wants a second deck in the same page.
2. **Every performance control is a Live parameter first.** Push reads Live
   parameters and nothing else; so do automation lanes and MIDI mapping. A
   crossfader that exists only in React cannot be played. The page may draw it,
   but the value comes from `surface.ts`.

## Where things go

- **`src/app/dj/surface.ts`** - the Live parameters, the state slots and the deck
  window. The ONLY place parameters are declared; the build generates the `live.*`
  objects from it.
- **`src/app/dj/App.tsx`** - the device view. Makes no sound. It is also the
  PARAMETER HUB: Max wires the `live.*` objects to this page, so it forwards every
  change to the deck window.
- **`src/app/dj/Deck.tsx`** - the deck window page. The only page that makes
  sound.
- **`src/app/dj/audio.ts`** - the audio graph, framework-free and unit-testable.
  Anything provable without a browser belongs here rather than in the component.
- **`src/app/dj/qobuz/`** - the Qobuz API, ported from `../qobuz-dj`
  (`qobuz_dj/qopy.py`). Transport and md5 are INJECTED, so the signing is testable
  with no network and no crypto.
- **`patcher/devices.mjs`** - the device manifest. Not parameters.

Anything general - patcher codegen, the Surface, window primitives, the wrapper
protocol - belongs UPSTREAM in `m4l-jweb`, not here. When in doubt, ask whether
another device repo would want it.

## Legal ground rules, which are also design constraints

- Qobuz's API is private and undocumented. This repo uses it the way `../qobuz-dj`
  does: app id and secret scraped client-side from the public web player bundle,
  never hardcoded, never committed, never checked into a fixture.
- **No credentials in the repo.** Not in a test, not in a `.env.example` with a
  real value, not in a comment. The auth token lives in a Live state slot, on the
  user's machine.
- A subscription covers personal listening. DJing in public is a performance
  licence no streaming subscription includes, and the API is not licensed for it
  either. That is why the LOCAL LIBRARY path is the primary one and the streaming
  path is optional - see `doc/PLAN.md`, "What ships first".
- Do not add anything that removes or works around a technical protection
  measure. There is nothing to work around here - Qobuz hands over a plain file
  URL - and if that ever changes, the answer is that the feature stops, not that
  it gets clever.

## Asking for a test in Live

Nothing about audio, timing or LiveAPI can be proven without Live, so a change
lands as a build to be tested by hand. Make that request SCHEMATIC:

1. Name the EXACT device - `alienmind-qobuz-dj`.
2. A table, and little else: check number, what to do, what should happen.
3. One line on what is expected to still be broken at this stop.
4. Ask for the result by check NUMBER, plus the Max console output.

Do NOT re-explain how Live works. In particular, never repeat that Live embeds a
copy of a device per set, or that an existing instance has to be deleted and
re-dragged to pick up a build. That is known.

## Scratch work goes in `tmp/`

Anything exploratory - an unpacked `.amxd`, a standalone spike, a scratch harness,
a response body you are reading once - goes under `tmp/`, which is gitignored. Not
the repo root.

A spike that answered its question is DELETED once the answer is written down (in
`doc/ARCHITECTURE.md`, `doc/DRAWER_OF_FAILED_IDEAS.md`, or upstream in
`m4l-jweb/doc/MAX-FACTS.md`). The finding is what has value; the scaffolding that
produced it is noise in a tree everyone else has to read.

## Branching

**No trunk-based development. Never commit directly to `main`.**

**The maintainer decides when a branch starts and when it merges. Do not do
either unprompted.** Green CI is not permission; it is a precondition for asking.
Never run `gh pr merge` or `gh pr close`. Do not run `gh pr create` unprompted.

Once a branch is asked for: `feat/<short-name>`, `fix/<short-name>`,
`docs/<short-name>`, `release/<version>`. Branch from an up-to-date `main`.

## Commit messages

**Commit messages are not for literature. For that we have the markdown.**

ONE LINE. `type: what changed`, stated plainly. No body.

    feat: decode a Qobuz FLAC into deck A
    fix: restart the source node on seek, which a buffer source cannot do
    docs: record the CORS spike result
    chore: gitignore tmp/

Types: `feat`, `fix`, `docs`, `chore`, `test`, `refactor`. No scope suffix by
default. The subject STATES, it does not argue.

Everything you were about to put in the body already has a home: the constraint
goes in a comment at that line, the measurement in `doc/ARCHITECTURE.md`, the dead
end in `doc/DRAWER_OF_FAILED_IDEAS.md`, the remaining work in `doc/TODO.md`, and
the case for the change in the PR summary.

Push commits thematically: one commit per feature or fix, not a mixed batch
squashed into one "misc changes" commit.

## Pull request summaries

The format - title, the Fix/Enhancement/Cleanup classification, and what to leave
out - is the `pr-summary` skill (`.claude/skills/pr-summary/SKILL.md`).

## Writing

Plain ASCII punctuation everywhere: code, comments, docs, commit messages. No em
dashes, en dashes, middle dots or typographic ellipses - use `-`, `,`, `...`.
Signal-flow arrows (`->`) and glyphs standing for real UI buttons are fine.

No LLM tells:

- No filler preambles in comments ("Note that...", "It's worth noting...").
- No inflated adjectives ("comprehensive", "robust", "powerful", "seamless") used
  as filler rather than as a specific claim.
- No listy comment blocks restating the structure of the code below them.

Comments say what the code cannot: a constraint, a trap, a fact measured against
real Live or real Qobuz behaviour. Not what the next line does. State it plainly
and do not dramatize it - no "this cost us a day" framing.

## Recording what was learned

- `doc/PLAN.md` - the staged implementation plan. The stage gates are the point:
  do not start a stage whose predecessor's gate has not been met.
- `doc/TODO.md` - the live ledger: what passed, what it measured, the exact next
  test. Finished work is DELETED from it rather than kept as a done-list.
- `doc/DRAWER_OF_FAILED_IDEAS.md` - approaches tried that did not work, WITH the
  reason. A failure recorded there is worth as much as a feature: it is what stops
  the same spike being run twice.
- `doc/ARCHITECTURE.md` - how what shipped actually works, with the technical
  detail.
- `README.md` - what a user can observe. No implementation detail.

## Verifying your work

```bash
pnpm build             # must emit the .amxd with no Max installed
pnpm test              # unit tests: signing, the audio maths
pnpm dev               # the device view in a browser, with a mocked Live
```

Almost everything is verifiable without Live. Reserve "load it in Live" for what
genuinely needs it: audio, timing and LiveAPI behaviour.

Do not claim the device works in Live unless you have actually seen it there. Say
what you verified and how.
