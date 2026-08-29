/**
 * App.tsx - the DEVICE VIEW: the mixer strip, and the way into the decks.
 *
 * This page makes no sound. The audio lives in the deck window (surface.ts,
 * `windows.deck`, `audio: true`), which is a separate [jweb~] page with its own
 * AudioContext and its own React tree. The two share nothing but Max messages -
 * so everything here is either a Live parameter (which both pages read) or a
 * `sendToWindow` call.
 *
 * The device view in Live is a fixed ~169 px tall and does not scroll, so what
 * fits is: what is on each deck, where it is, and the crossfader.
 *
 *   pnpm dev
 *
 * runs this in a browser with a mocked Live beside it - a transport, a parameter
 * panel and a log of every message crossing the bridge.
 */
import { useEffect, useState } from "react";
import { bindInlet, sendToWindow } from "@m4l-jweb/bridge";
import { useParam, useStateSync, useSurface, useWindow } from "@m4l-jweb/surface/react";
import { useDevice } from "../shared/device";
import { Frame } from "../shared/Frame";
import { WINDOW } from "./protocol";
import surface from "./surface";

/** What the window reports about a playing deck. Not persisted - a playhead is not state. */
interface Position {
  seconds: number;
  duration: number;
}

export default function App() {
  const device = useDevice();
  const deckWindow = useWindow(surface, "deck");
  const [xfader, setXfader] = useParam(surface, "xfader");
  const [params] = useSurface(surface);
  const [decks] = useStateSync(surface, "decks");
  const [pos, setPos] = useState<Record<string, Position>>({});

  // FORWARD EVERY PARAMETER TO THE WINDOW.
  //
  // Max wires the live.* objects to the DEVICE VIEW's [jweb]; the deck window is a
  // second Chromium context Max never wired to them. So a knob turn, an automation
  // lane and a Push encoder all land here, and the audio graph learns about them
  // only because this effect passes them on.
  //
  // It fires per render on a changed bag, which is 20 Hz at worst - the same rate
  // the transport already polls at, and far below what a message inlet minds.
  useEffect(() => {
    for (const [id, value] of Object.entries(params)) {
      sendToWindow("deck", WINDOW.param, JSON.stringify({ id, value }));
    }
  }, [params]);

  useEffect(() => {
    // The window is authoritative about playback: it owns the AudioContext, so
    // the device view learns where a deck is by being told.
    bindInlet(WINDOW.position, (raw) => {
      const m = JSON.parse(String(raw)) as { deck: string; seconds: number; duration: number };
      setPos((p) => ({ ...p, [m.deck]: { seconds: m.seconds, duration: m.duration } }));
    });
  }, []);

  return (
    <Frame title="Qobuz DJ" device={device}>
      {(["A", "B"] as const).map((side) => (
        <div key={side}>
          <dt>deck {side}</dt>
          <dd>
            {decks[side] ? `${decks[side]!.artist} - ${decks[side]!.title}` : "empty"}
            {pos[side] ? ` (${pos[side].seconds.toFixed(1)}s / ${pos[side].duration.toFixed(1)}s)` : ""}
          </dd>
        </div>
      ))}

      <dt>crossfader</dt>
      <dd>
        <input type="range" min={-1} max={1} step={0.01} value={xfader} onChange={(e) => setXfader(Number(e.target.value))} />
        {xfader.toFixed(2)}
      </dd>

      <dt>decks</dt>
      <dd>
        <button onClick={deckWindow.open}>open</button> <button onClick={deckWindow.close}>close</button>
      </dd>
    </Frame>
  );
}
