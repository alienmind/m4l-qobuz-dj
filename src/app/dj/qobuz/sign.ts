/**
 * sign.ts - the Qobuz API request signature, as a pure function.
 *
 * Ported from qobuz-dj (`qobuz_dj/qopy.py`, `api_call`). Signed endpoints hash a
 * concatenation of the endpoint's words, its parameters in a FIXED order, the
 * request timestamp and the app secret. The order is not alphabetical and not the
 * order the parameters are sent in - it is the order the Qobuz web player uses,
 * and any other order returns HTTP 400 with no hint about which part was wrong.
 *
 * The md5 is INJECTED rather than imported. That keeps this file testable with no
 * crypto at all: the payload string is the part that is easy to get wrong, and it
 * can be asserted directly against the known-good strings from qobuz-dj.
 */

/** Seconds since the epoch, as Qobuz wants it - not milliseconds. */
export const requestTs = (now = Date.now()): number => Math.floor(now / 1000);

/**
 * The string that gets hashed for `track/getFileUrl`.
 *
 * `trackgetFileUrl` + `format_id<n>` + `intentstream` + `track_id<n>` + ts + secret.
 * `intent` is always `stream`, even when the caller means to keep the file: it is
 * part of the signed payload, so it is not a knob.
 */
export function fileUrlPayload(trackId: number | string, formatId: FormatId, ts: number, secret: string): string {
  return `trackgetFileUrlformat_id${formatId}intentstreamtrack_id${trackId}${ts}${secret}`;
}

/** The string that gets hashed for `favorite/getUserFavorites`. */
export function favoritesPayload(ts: number, secret: string): string {
  return `favoritegetUserFavorites${ts}${secret}`;
}

/**
 * Qobuz's quality ids. 5 is MP3 320; the rest are FLAC at rising resolutions.
 *
 * 6 (16/44.1) is the default for a deck and not a compromise: Chromium decodes it
 * natively, it is CD quality, and 24/192 is four times the download for a stream
 * the AudioContext resamples to the hardware rate anyway.
 */
export const FORMATS = { mp3: 5, flac: 6, hires96: 7, hires192: 27 } as const;
export type FormatId = (typeof FORMATS)[keyof typeof FORMATS];

/** Build the query for a signed call, given the hash the caller computed. */
export function signedParams(base: Record<string, string | number>, ts: number, sig: string): Record<string, string> {
  const out: Record<string, string> = { request_ts: String(ts), request_sig: sig };
  for (const [k, v] of Object.entries(base)) out[k] = String(v);
  return out;
}
