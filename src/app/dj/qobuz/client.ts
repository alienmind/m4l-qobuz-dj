/**
 * client.ts - the Qobuz API, ported from qobuz-dj's `qopy.py`.
 *
 * TRANSPORT IS INJECTED, and that is the whole design of this file.
 *
 * The page is served from a `file://` origin inside [jweb], so it is a `null`
 * origin to `www.qobuz.com` and every cross-origin request is subject to CORS on
 * a server that only ever had to serve its own web player. Whether that works is
 * a question with an answer, and until it has one this module refuses to depend
 * on it: `HttpGet` is either the page's `fetch` or a round trip through Max's
 * `[maxurl]` (`fetchToFile` to a temp file, read the file back), and nothing in
 * here can tell the difference.
 *
 * See doc/PLAN.md, stage 1 - the spike that decides which one ships.
 */
import { FORMATS, type FormatId, fileUrlPayload, requestTs, signedParams } from "./sign";

export const API_BASE = "https://www.qobuz.com/api.json/0.2/";

/** GET a URL and parse JSON. Whatever performs it, it carries the app id and token headers. */
export type HttpGet = (url: string, headers: Record<string, string>) => Promise<unknown>;

/** md5, hex, lowercase. Injected so `sign.ts` stays crypto-free and testable. */
export type Md5 = (input: string) => string;

export interface ClientOptions {
  appId: string;
  secret: string;
  userAuthToken?: string;
  get: HttpGet;
  md5: Md5;
  /** Overridable so a test can pin the timestamp the signature is built from. */
  now?: () => number;
}

export interface TrackFile {
  /** The signed, time-limited URL of the actual audio file. Plain HTTPS, no DRM. */
  url: string;
  /** Qobuz's own words for what it handed over. `flac` or `mp3`. */
  mimeType: string;
  sampleRate: number;
  bitDepth: number;
  /** Seconds. */
  duration: number;
}

export class QobuzClient {
  constructor(private readonly opts: ClientOptions) {}

  private headers(): Record<string, string> {
    const h: Record<string, string> = { "X-App-Id": this.opts.appId };
    if (this.opts.userAuthToken) h["X-User-Auth-Token"] = this.opts.userAuthToken;
    return h;
  }

  private url(endpoint: string, params: Record<string, string>): string {
    return `${API_BASE}${endpoint}?${new URLSearchParams(params).toString()}`;
  }

  /**
   * Resolve a track id to a playable file URL.
   *
   * The returned URL is SIGNED AND SHORT-LIVED. Resolve it at load time, not at
   * search time: a set opened at home and played four hours later would otherwise
   * hand the deck a URL that expired somewhere in between, and the failure lands
   * mid-mix rather than at the point the user clicked.
   */
  async fileUrl(trackId: number | string, formatId: FormatId = FORMATS.flac): Promise<TrackFile> {
    const ts = requestTs(this.opts.now?.() ?? Date.now());
    const sig = this.opts.md5(fileUrlPayload(trackId, formatId, ts, this.opts.secret));
    const params = signedParams({ track_id: trackId, format_id: formatId, intent: "stream" }, ts, sig);
    const body = (await this.opts.get(this.url("track/getFileUrl", params), this.headers())) as Record<string, unknown>;
    if (typeof body.url !== "string") throw new Error(`qobuz: no url in getFileUrl reply (${JSON.stringify(body).slice(0, 200)})`);
    return {
      url: body.url,
      mimeType: String(body.mime_type ?? ""),
      sampleRate: Number(body.sampling_rate ?? 0) * 1000,
      bitDepth: Number(body.bit_depth ?? 0),
      duration: Number(body.duration ?? 0),
    };
  }

  /** Search tracks. Unsigned - only getFileUrl and the favourites list need the secret. */
  async searchTracks(query: string, limit = 25): Promise<unknown> {
    return this.opts.get(this.url("track/search", { query, limit: String(limit) }), this.headers());
  }
}
