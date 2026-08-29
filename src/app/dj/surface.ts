/**
 * surface.ts - the mixer's Live parameters, and the window that makes the sound.
 *
 * Push reads Live parameters and nothing else, so every control a hand should reach
 * for during a set is declared HERE, not only in React. The rule that follows from
 * that: the deck window may DRAW a crossfader, but the value it draws comes from
 * this parameter, so the encoder, the automation lane and the page never disagree.
 *
 * Ranges are in real units (dB, Hz, semitones) because Live's readout, Push's
 * readout and the app all take the same number. A 0..1 gain that a chain secretly
 * scales lies to all three at once.
 */
import { button, defineSurface, dial, state, toggle, window } from "@m4l-jweb/surface";
import type { DialSpec, ToggleSpec } from "@m4l-jweb/surface";

/** One deck's parameters, named by side. Written as a mapped type so the literal ids survive the spread. */
type Side = "A" | "B";
type DeckParams<S extends Side> = { [K in `gain${S}` | `hi${S}` | `mid${S}` | `lo${S}` | `filter${S}` | `pitch${S}`]: DialSpec } & {
  [K in `play${S}` | `cue${S}` | `loop${S}`]: ToggleSpec;
};

/**
 * Both decks are identical, so the declaration is written once and stamped twice.
 *
 * The cast is what keeps the keys LITERAL. A computed key widens an object to
 * `Record<string, ...>`, and a widened spread would leave defineSurface unable to
 * check that a bank names a parameter that exists - which is the one thing the
 * declaration is there to catch.
 */
const deck = <S extends Side>(side: S): DeckParams<S> =>
  ({
    /**
     * Trim, in dB. -60 is the floor rather than -inf: a dial that can reach silence
     * is the crossfader's job, and a trim that bottoms out is a deck you cannot
     * find again by ear.
     */
    [`gain${side}`]: dial({ range: [-60, 6], default: 0, unit: "dB", short: `Gain${side}` }),
    /**
     * Three-band EQ, in dB, killable. -26 dB is the usual DJ-mixer kill depth; a
     * true -inf band is a different control and nobody automates it.
     */
    [`hi${side}`]: dial({ range: [-26, 6], default: 0, unit: "dB", short: `Hi${side}` }),
    [`mid${side}`]: dial({ range: [-26, 6], default: 0, unit: "dB", short: `Mid${side}` }),
    [`lo${side}`]: dial({ range: [-26, 6], default: 0, unit: "dB", short: `Lo${side}` }),
    /**
     * ONE bipolar filter knob, the way a DJ mixer has it: below centre a lowpass
     * sweeps down, above centre a highpass sweeps up, centre is bypass. Two
     * parameters would be two hands.
     */
    [`filter${side}`]: dial({ range: [-1, 1], default: 0, short: `Filt${side}` }),
    /**
     * Pitch in SEMITONES, not percent, and not `playbackRate`. The page converts
     * (rate = 2 ** (st / 12)); the parameter stays in the unit Live can print and a
     * musician can reason about. +-8 st is wider than a turntable and narrower than
     * a range nobody uses.
     */
    [`pitch${side}`]: dial({ range: [-8, 8], default: 0, unit: "st", short: `Pitch${side}` }),
    /** Transport. A toggle rather than a button so an automation lane can hold it. */
    [`play${side}`]: toggle({ default: false, short: `Play${side}` }),
    /**
     * Jump to the deck's cue point. A momentary that the page treats as an EDGE,
     * because Live re-sends a parameter's value on load and a level-triggered cue
     * would fire on every set open.
     */
    [`cue${side}`]: toggle({ default: false, short: `Cue${side}` }),
    [`loop${side}`]: toggle({ default: false, short: `Loop${side}` }),
  }) as DeckParams<S>;

export default defineSurface({
  params: {
    /**
     * -1 is deck A alone, +1 is deck B alone. The page applies a constant-power
     * curve; the parameter stays linear so automation drawn in Live looks like
     * the fader move it was.
     */
    xfader: dial({ range: [-1, 1], default: 0, format: (v) => (v < -0.99 ? "A" : v > 0.99 ? "B" : v.toFixed(2)), short: "Xfade" }),
    /** Master trim after the crossfader, before [jweb~] hands the signal to MSP. */
    master: dial({ range: [-60, 6], default: 0, unit: "dB", short: "Master" }),
    /**
     * Beat-sync B to A. Not a dial: it sets deck B's rate from the two analysed
     * tempos and nudges its phase, which is a decision, not a travel.
     */
    sync: toggle({ default: false, short: "Sync" }),
    ...deck("A"),
    ...deck("B"),
    /** The way back from the native panel to the web UI. See `layout.switch`. */
    panel: button({ default: false, label: "Web", short: "Web" }),
  },

  /**
   * Push renders eight encoders per page, so the banks ARE the performance layout.
   * Mix first because it is what a hand reaches for blind; the EQ pages sit either
   * side of it.
   *
   * A parameter may appear in ONE bank only - defineSurface refuses a repeat - so
   * transport lives on the Mix page, where both decks' Play and Cue sit side by
   * side, rather than being repeated on each deck's own page.
   */
  banks: [
    { name: "Mix", params: ["xfader", "master", "gainA", "gainB", "playA", "playB", "cueA", "cueB"] },
    { name: "Deck A", params: ["hiA", "midA", "loA", "filterA", "pitchA", "loopA"] },
    { name: "Deck B", params: ["hiB", "midB", "loB", "filterB", "pitchB", "loopB", "sync"] },
  ],

  /**
   * The blind-operation panel: the mixer as native Max dials, in the device view,
   * for when the deck window is closed and the laptop screen is showing something
   * else. `panel: true` layers it over the web UI and `panel` flips back.
   */
  layout: {
    native: {
      params: ["gainA", "hiA", "midA", "loA", "xfader", "gainB", "hiB", "midB", "loB", "master"],
      rows: [5, 5],
      panel: true,
      switch: "panel",
    },
  },

  /**
   * What survives a save, per device instance. None of it is a parameter: Live
   * never looks inside a state slot, and a cue point is not something to automate.
   */
  state: {
    /** What each deck is loaded with, and where its markers are. */
    decks: state<Record<"A" | "B", DeckState | null>>({ default: { A: null, B: null } }),
    /** The Qobuz auth token, so a set reopened at the venue is already logged in. */
    session: state<QobuzSession | null>({ default: null }),
  },

  windows: {
    /**
     * THE DECKS, and this device's SOUND.
     *
     * `audio: true` compiles the page to [jweb~] and sums its L/R into the
     * device's signal path. It is pulsed open once at load, so the AudioContext
     * exists whether or not the window is ever opened - the mix keeps playing
     * with the window closed.
     *
     * ONE window for BOTH decks. Two audio windows would be two Chromium
     * contexts with no shared memory and no way to sum in the page, so a
     * crossfader across them could only be built out of two [jweb~] objects and
     * MSP gain, and the waveform in one could never see the other.
     *
     * `latency` starts at the value gugelhupf measured: the object default
     * (~21 ms at 48 kHz) underran a sustained tone within 30 seconds, and 66 ms
     * (the documented maximum, 3x the minimum) rode it out. A DJ mix is
     * continuous playback, the least latency-sensitive thing a device can do,
     * so spend it. Correct with Track Delay if it matters.
     */
    deck: window({
      title: "Qobuz DJ",
      width: 1180,
      height: 800,
      entry: "Deck",
      audio: true,
      latency: 66,
      // A window you work IN while the set plays, but which must not vanish
      // behind Live the moment the mixer is clicked.
      alwaysOnTop: true,
    }),

  },
});

/** One deck's loaded track and its markers. Persisted, so a reopened set is where you left it. */
export interface DeckState {
  /** Absolute path of a local file, or a `qobuz:<trackId>` reference resolved at load. */
  source: string;
  title: string;
  artist: string;
  /** Seconds. Analysed on load, editable by hand. */
  bpm: number | null;
  /** Seconds from the start of the file to the first downbeat. */
  beatOffset: number;
  /** Cue points, in seconds. Index 0 is the one `cueA`/`cueB` jumps to. */
  cues: number[];
}

/** What a login leaves behind. The password is never stored - only the token Qobuz issued. */
export interface QobuzSession {
  userAuthToken: string;
  appId: string;
  /** The secret the signing scheme needs, scraped from the web player bundle. */
  secret: string;
  /** Epoch ms. A token outlives a set, but not forever. */
  obtainedAt: number;
}
