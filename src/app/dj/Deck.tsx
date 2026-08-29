/**
 * Deck.tsx - the deck window, and the only page of this device that makes sound.
 *
 * It is compiled to [jweb~] (surface.ts, `windows.deck`, `audio: true`), so its
 * AudioContext output is the track. Live pulses it open once at device load, so
 * the graph exists and keeps playing whether or not anyone opens the window.
 *
 * It has NO direct access to Live parameters. Max wired the live.* objects to the
 * device view, which forwards each change here as `dj_param`. That indirection is
 * the reason a knob turn and a Push encoder both work without this page knowing
 * either exists.
 */
import { useEffect, useRef, useState } from "react";
import { bindInlet, outlet, uiReady } from "@m4l-jweb/bridge";
import { Mixer, type Side } from "./audio";
import { WINDOW } from "./protocol";

export default function Deck() {
  const mixer = useRef<Mixer | null>(null);
  const [loaded, setLoaded] = useState<Record<string, { title: string; artist: string; duration: number }>>({});
  const [pos, setPos] = useState<Record<string, number>>({ A: 0, B: 0 });

  useEffect(() => {
    // One AudioContext for the life of the page. Created on first effect rather
    // than at module scope so a re-render never builds a second graph, which
    // would sum two mixes into the same track.
    const m = new Mixer();
    mixer.current = m;

    bindInlet(WINDOW.param, (raw) => {
      const { id, value } = JSON.parse(String(raw)) as { id: string; value: number | boolean };
      applyParam(m, id, value);
    });

    bindInlet(WINDOW.load, (raw) => {
      const msg = JSON.parse(String(raw)) as { deck: Side; url: string; title: string; artist: string };
      m.decks[msg.deck]
        .load(msg.url)
        .then((buf) => {
          setLoaded((l) => ({ ...l, [msg.deck]: { title: msg.title, artist: msg.artist, duration: buf.duration } }));
          outlet(WINDOW.loaded, JSON.stringify({ deck: msg.deck, duration: buf.duration }));
        })
        .catch((e: unknown) => outlet(WINDOW.failed, JSON.stringify({ deck: msg.deck, reason: String(e) })));
    });

    bindInlet(WINDOW.seek, (raw) => {
      const msg = JSON.parse(String(raw)) as { deck: Side; seconds: number };
      m.decks[msg.deck].seek(msg.seconds);
    });

    // The playhead is reported, not shared: the device view is a different
    // Chromium context and cannot read this graph.
    const timer = window.setInterval(() => {
      for (const side of ["A", "B"] as const) {
        const d = m.decks[side];
        setPos((p) => ({ ...p, [side]: d.position }));
        outlet(WINDOW.position, JSON.stringify({ deck: side, seconds: d.position, duration: d.duration }));
      }
    }, 100);

    uiReady();
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main>
      <h1>Qobuz DJ</h1>
      {(["A", "B"] as const).map((side) => (
        <section key={side}>
          <h2>deck {side}</h2>
          <p>{loaded[side] ? `${loaded[side].artist} - ${loaded[side].title}` : "empty"}</p>
          <p>
            {pos[side].toFixed(1)}s / {(loaded[side]?.duration ?? 0).toFixed(1)}s
          </p>
        </section>
      ))}
    </main>
  );
}

/**
 * One parameter, applied to the graph.
 *
 * A switch on the id rather than a map of setters, because the deck-scoped ids are
 * a name plus a side (`hiA`) and splitting them is the whole dispatch.
 */
function applyParam(m: Mixer, id: string, value: number | boolean): void {
  if (id === "xfader") return m.setCrossfade(Number(value));
  if (id === "master") return m.setMaster(Number(value));

  const side = id.endsWith("A") ? "A" : id.endsWith("B") ? "B" : null;
  if (!side) return;
  const deck = m.decks[side];
  const control = id.slice(0, -1);

  switch (control) {
    case "gain":
      return deck.setTrim(Number(value));
    case "hi":
    case "mid":
    case "lo":
      return deck.setEq(control, Number(value));
    case "filter":
      return deck.setFilter(Number(value));
    case "pitch":
      return deck.setPitch(Number(value));
    case "play":
      return value ? deck.play() : deck.stop();
    default:
      // cue and loop are edge-triggered and stateful; they are stage 4 work
      // (doc/PLAN.md) and are deliberately not level-applied here.
      return;
  }
}
