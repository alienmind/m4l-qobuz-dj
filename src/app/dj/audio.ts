/**
 * audio.ts - the mixer's audio graph. Runs in the DECK WINDOW only.
 *
 * The whole reason this project is possible: a Qobuz file URL is plain HTTPS to a
 * FLAC or MP3, so `decodeAudioData` hands back an AudioBuffer and every DJ control
 * is an ordinary Web Audio node. Nothing here would work against a DRM stream,
 * where the samples never reach the AudioContext at all.
 *
 * One AudioContext, both decks. The window's output is [jweb~]'s L/R, summed into
 * the device's signal path, so the AudioContext IS the track.
 *
 *   source -> trim -> lo -> mid -> hi -> filter -> xfade -> master -> destination
 *
 * The EQ is three peaking/shelving biquads rather than a crossover, because a DJ
 * EQ is a tone control that has to be flat at 0 dB and killable at the bottom, and
 * a Linkwitz-Riley crossover is neither for free.
 */

export type Side = "A" | "B";

/** Where a deck's samples come from. A local path is turned into a file:// URL by the caller. */
export interface DeckSource {
  url: string;
  title: string;
  artist: string;
}

const dbToGain = (db: number): number => (db <= -60 ? 0 : Math.pow(10, db / 20));

/** Semitones to playback rate. A deck's pitch parameter is in semitones; the node wants a ratio. */
export const semitonesToRate = (st: number): number => Math.pow(2, st / 12);

/**
 * Constant-power crossfade. `x` runs -1 (deck A alone) to +1 (deck B alone).
 *
 * Equal-power rather than linear because two uncorrelated tracks at the halfway
 * point of a linear fade are 3 dB quieter than either alone - an audible dip in
 * the middle of every transition, which is precisely where nobody wants one.
 */
export function crossfadeGains(x: number): [number, number] {
  const t = (Math.max(-1, Math.min(1, x)) + 1) / 2;
  return [Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2)];
}

/** One deck: a buffer, a source node that is recreated per play, and its channel strip. */
export class Deck {
  readonly trim: GainNode;
  readonly lo: BiquadFilterNode;
  readonly mid: BiquadFilterNode;
  readonly hi: BiquadFilterNode;
  readonly filter: BiquadFilterNode;
  readonly fader: GainNode;

  buffer: AudioBuffer | null = null;
  source: AudioBufferSourceNode | null = null;
  /** Seconds into the buffer where the current source started. */
  private offset = 0;
  /** ctx.currentTime when it started, or null when stopped. */
  private startedAt: number | null = null;
  private rate = 1;

  constructor(private readonly ctx: AudioContext) {
    this.trim = ctx.createGain();
    this.lo = ctx.createBiquadFilter();
    this.lo.type = "lowshelf";
    this.lo.frequency.value = 200;
    this.mid = ctx.createBiquadFilter();
    this.mid.type = "peaking";
    this.mid.frequency.value = 1000;
    this.mid.Q.value = 0.8;
    this.hi = ctx.createBiquadFilter();
    this.hi.type = "highshelf";
    this.hi.frequency.value = 4000;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "allpass";
    this.fader = ctx.createGain();

    this.trim.connect(this.lo).connect(this.mid).connect(this.hi).connect(this.filter).connect(this.fader);
  }

  get duration(): number {
    return this.buffer?.duration ?? 0;
  }

  /** Where the playhead is, in seconds, whether or not it is moving. */
  get position(): number {
    if (this.startedAt === null) return this.offset;
    return this.offset + (this.ctx.currentTime - this.startedAt) * this.rate;
  }

  get playing(): boolean {
    return this.startedAt !== null;
  }

  async load(url: string): Promise<AudioBuffer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const bytes = await res.arrayBuffer();
    this.stop();
    this.buffer = await this.ctx.decodeAudioData(bytes);
    this.offset = 0;
    return this.buffer;
  }

  /**
   * Start from the current playhead.
   *
   * A new AudioBufferSourceNode every time is not waste, it is the API: a source
   * node is single-use, and `stop()` makes it permanently unusable.
   */
  play(): void {
    if (!this.buffer || this.startedAt !== null) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this.rate;
    src.connect(this.trim);
    src.start(0, this.offset);
    this.source = src;
    this.startedAt = this.ctx.currentTime;
  }

  stop(): void {
    if (this.source) {
      this.offset = this.position;
      try {
        this.source.stop();
      } catch {
        // Already stopped. Not worth branching on: the node is dead either way.
      }
      this.source.disconnect();
      this.source = null;
    }
    this.startedAt = null;
  }

  /** Jump. Restarts the source when playing, because a buffer source cannot seek. */
  seek(seconds: number): void {
    const wasPlaying = this.playing;
    this.stop();
    this.offset = Math.max(0, Math.min(this.duration, seconds));
    if (wasPlaying) this.play();
  }

  setPitch(semitones: number): void {
    this.rate = semitonesToRate(semitones);
    // Ramp rather than jump: a step change in playback rate is a click, and the
    // playhead maths above assumes one rate for the whole run, so the ramp has to
    // be short enough to stay inside the position error a 20 Hz UI can see.
    if (this.source) this.source.playbackRate.setTargetAtTime(this.rate, this.ctx.currentTime, 0.01);
  }

  setTrim(db: number): void {
    this.trim.gain.value = dbToGain(db);
  }

  setEq(band: "lo" | "mid" | "hi", db: number): void {
    this[band].gain.value = db;
  }

  /**
   * The bipolar filter knob. Below centre a lowpass sweeps down from 20 kHz; above
   * centre a highpass sweeps up from 20 Hz; a dead band around centre is `allpass`,
   * because a lowpass parked at Nyquist still colours the top end.
   */
  setFilter(x: number): void {
    if (Math.abs(x) < 0.02) {
      this.filter.type = "allpass";
      return;
    }
    if (x < 0) {
      this.filter.type = "lowpass";
      this.filter.frequency.value = 20000 * Math.pow(20 / 20000, -x);
    } else {
      this.filter.type = "highpass";
      this.filter.frequency.value = 20 * Math.pow(20000 / 20, x);
    }
  }
}

/** Both decks, the crossfader and the master trim. */
export class Mixer {
  readonly ctx: AudioContext;
  readonly decks: Record<Side, Deck>;
  readonly master: GainNode;

  constructor() {
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.decks = { A: new Deck(this.ctx), B: new Deck(this.ctx) };
    this.decks.A.fader.connect(this.master);
    this.decks.B.fader.connect(this.master);
  }

  setCrossfade(x: number): void {
    const [a, b] = crossfadeGains(x);
    this.decks.A.fader.gain.value = a;
    this.decks.B.fader.gain.value = b;
  }

  setMaster(db: number): void {
    this.master.gain.value = dbToGain(db);
  }
}
