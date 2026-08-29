/**
 * protocol.ts - every selector crossing this device's bridge.
 *
 * An unrouted selector is not an error at runtime, it is a message falling on the
 * floor, so this file is the single source of truth for both sides. The library
 * names are SPREAD in rather than retyped: a rename upstream then becomes a type
 * error here instead of silence.
 *
 * The parameter selectors are not listed one by one. The build generates a
 * `live.*` object per entry in surface.ts and routes `<id>` in and `set_<id>` out
 * for each, so `useParam()` is the way to reach them - the ones below are what the
 * surface cannot express.
 */
import { DEVICE_IN, FILES_IN, STATE_OUT } from "@m4l-jweb/bridge";

/** Device -> UI. */
export const IN = {
  ...DEVICE_IN,
  ...FILES_IN,
  /**
   * wrapper -> page: the answer to an `http_get`, as one JSON string
   * `{ id, status, error, body }`.
   *
   * ONE symbol, not four atoms, for the same reason the WINDOW payloads below are:
   * a body reassembled by position on the far side is a contract that breaks the
   * first time a field moves, and `error` carries a human-readable message with
   * spaces in it.
   */
  http_get_done: "http_get_done",
} as const;

/** UI -> device. */
export const OUT = {
  ...STATE_OUT,
  /** UI -> wrapper: page ready, send me the current state. */
  ui_ready: "ui_ready",
  /**
   * page -> wrapper: GET this URL for me. `http_get <id> <url> <headers-json>`.
   *
   * THE PAGE HAS NO HTTP CLIENT OF ITS OWN. A [jweb] page loads from `file://`,
   * which is a `null` Origin, and Qobuz sends no ACAO that satisfies it - measured
   * in Live, see doc/ARCHITECTURE.md. `[maxurl]` is libcurl and has no origin at
   * all, so every request goes out through Max and the reply comes back on
   * `http_get_done`.
   */
  http_get: "http_get",
} as const;

/**
 * Device view <-> deck window, over `sendToWindow`.
 *
 * EVERY PAYLOAD HERE IS A JSON STRING. `sendToWindow` carries one value, and a
 * multi-field message split into atoms would have to be reassembled on the other
 * side by position - which is the kind of contract that breaks silently when a
 * field is added in the middle.
 *
 * These do NOT go through Live parameters, and the reason is worth stating: a
 * parameter is polled at 20 Hz and saved with the set, which is right for a knob
 * and wrong for a playhead. Anything continuous or transient - the position of a
 * playing deck, a waveform that has just finished decoding, a search result the
 * user clicked - travels here instead.
 *
 * The window is the AUDIO one, so it is authoritative about playback: the device
 * view asks, the window answers with what actually happened.
 */
export const WINDOW = {
  /**
   * view -> window: a Live parameter changed. `{ id, value }`.
   *
   * The device view is the PARAMETER HUB, and it has to be: parameter values reach
   * the page that Max wired to the live.* objects, which is the device view, and a
   * window page is a separate Chromium context that Max never wired to anything.
   * So the crossfader the audio graph applies arrives here, forwarded, rather than
   * being read from Live in the window.
   */
  param: "dj_param",
  /** view -> window: put this file on a deck. `{ deck, source, title, artist }`. */
  load: "dj_load",
  /** view -> window: seek a deck to a time in seconds. `{ deck, seconds }`. */
  seek: "dj_seek",
  /** view -> window: set or clear a cue marker. `{ deck, index, seconds }`. */
  cue: "dj_cue",
  /** window -> view: playhead and level, ~10 Hz. `{ deck, seconds, duration, rms }`. */
  position: "dj_position",
  /** window -> view: a deck finished decoding. `{ deck, duration, bpm, beatOffset, peaks }`. */
  loaded: "dj_loaded",
  /** window -> view: a deck failed to load, with the reason a human can act on. */
  failed: "dj_failed",
} as const;
