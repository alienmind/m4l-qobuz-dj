/**
 * devices.mjs - the device manifest. Read by @m4l-jweb/build, which generates a
 * patcher per entry and writes the .amxd.
 *
 * Parameters are NOT here. They live in src/app/dj/surface.ts, which is also
 * where the sounding window is declared.
 */
export default [
  {
    /**
     * The mixer. An AUDIO effect, not an instrument, for two reasons that both
     * matter later: an audio effect with a `passthrough` chain can sit on any
     * track including Master without touching what is already there, and
     * createAudioClip() needs an audio track if a recorded mix is ever wanted.
     *
     * The sound does not come from a chain. It comes from the `deck` window
     * declared in surface.ts with `audio: true`, which compiles to [jweb~] and
     * is summed into this device's signal path. One window, both decks, one
     * AudioContext - two audio windows share no memory and no audio (see
     * m4l-jweb doc/MAX-FACTS.md, "[jweb~] has audio OUT and no audio IN").
     */
    name: "alienmind-qobuz-dj",
    ui: "dj",
    type: "audio",
    /**
     * `download` puts [maxurl] in the patcher and routes its replies back to [js].
     * That is the device's HTTP client, and it is not a fallback: measured in Live,
     * `fetch` from the page cannot reach Qobuz at all, because a [jweb] page is a
     * `file://` origin and Qobuz sends no ACAO that a null origin satisfies
     * (doc/ARCHITECTURE.md, "CORS"). [maxurl] is libcurl - no origin, no CORS.
     */
    chains: ["passthrough", "download"],
    unmatchedTo: "js",
  },
];
