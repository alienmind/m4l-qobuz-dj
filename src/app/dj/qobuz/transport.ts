/**
 * transport.ts - the `HttpGet` that `client.ts` actually runs on.
 *
 * THE PAGE HAS NO HTTP CLIENT. A [jweb] page loads from `file://`, which is a
 * `null` Origin to every remote host, and Qobuz sends no
 * `Access-Control-Allow-Origin` that satisfies it - its web player is same-origin
 * and never needed one. Measured in Live: the request leaves the machine (a
 * `no-cors` fetch resolves opaque, XHR reaches readyState 4 with status 0) and
 * Chromium withholds the response. A control host that answers `ACAO: *` returns
 * 200 from the same page in the same session, so nothing is wrong with the page.
 * See doc/ARCHITECTURE.md, "CORS".
 *
 * So the request goes out through Max instead. `[maxurl]` is libcurl: no Origin
 * header, no preflight, and CORS does not exist for it. This module is the page's
 * half of that round trip; `wrapper/device.ts` is Max's.
 *
 * NOTHING IS WRITTEN TO DISK. The library's `fetchToFile` sets maxurl's
 * `filename_out`, and Max's own reference says that key is exactly what EMPTIES
 * the response dictionary's `body`. Omitting it hands the body back in the dict,
 * which is what every JSON call wants. Audio is the exception and stays a file - a
 * FLAC through a Max dict is tens of megabytes of atoms, and the local library
 * needs it on disk anyway.
 *
 * `send` and `receive` are INJECTED so this is testable with no Max and no
 * network: the test drives both ends of the round trip directly.
 */
import type { HttpGet } from "./client";
import { IN, OUT } from "../protocol";

/** What `wrapper/device.ts` sends back on `http_get_done`. */
export interface HttpReply {
  id: string;
  /** libcurl's HTTP status. 0 means the request never got one. */
  status: number;
  /** Empty when the request succeeded. maxurl reports some failures as 200 WITH an error. */
  error: string;
  body: string;
}

/** GET a URL through Max and resolve with the response body as TEXT. */
export type MaxHttp = (url: string, headers?: Record<string, string>) => Promise<string>;

export interface TransportPorts {
  /** Emit `http_get <id> <url> <headers-json>` to Max. */
  send: (selector: string, id: string, url: string, headersJson: string) => void;
  /** Bind the `http_get_done` reply. Called once. */
  receive: (selector: string, handler: (raw: unknown) => void) => void;
  /** Overridable so a test is not at the mercy of a timer. */
  timeoutMs?: number;
}

/**
 * An `HttpGet` that routes through Max.
 *
 * Requests are keyed by an id and answered out of order safely, because
 * `[maxurl]` runs several at once and the reply carries the id it was asked with.
 * A request that is never answered rejects on a timeout rather than leaking its
 * resolver: a signed URL that silently never arrives would strand a deck load with
 * no error to show the user.
 */
export function createMaxHttp(ports: TransportPorts): MaxHttp {
  const pending = new Map<string, { resolve: (v: string) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  const timeoutMs = ports.timeoutMs ?? 30000;
  let seq = 0;

  ports.receive(IN.http_get_done, (raw) => {
    let reply: HttpReply;
    try {
      reply = JSON.parse(String(raw)) as HttpReply;
    } catch {
      // A reply we cannot parse cannot be matched to a request either, so there is
      // nobody to reject. Dropping it is the only option; it must not throw here
      // and take down the inlet handler for every LATER reply.
      return;
    }

    const waiting = pending.get(reply.id);
    if (!waiting) return;
    pending.delete(reply.id);
    clearTimeout(waiting.timer);

    // ORDER MATTERS. maxurl reports a transport or filesystem failure as status 200
    // with an `error` key, so the error is checked before the status, and the status
    // before the body - otherwise a failed request parses its empty body as JSON and
    // fails as a syntax error instead of as what went wrong.
    if (reply.error) return waiting.reject(new Error(`maxurl: ${reply.error}`));
    if (reply.status < 200 || reply.status >= 300) {
      // Qobuz puts its own message in the body of a 4xx, and it is the only thing
      // that distinguishes a bad app id from a bad signature from an expired token.
      return waiting.reject(new Error(`HTTP ${reply.status}: ${reply.body.slice(0, 200)}`));
    }
    waiting.resolve(reply.body);
  });

  return (url: string, headers: Record<string, string> = {}) =>
    new Promise<string>((resolve, reject) => {
      const id = `q${seq++}`;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`qobuz: no answer from Max after ${timeoutMs} ms (${url.slice(0, 120)})`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      ports.send(OUT.http_get, id, url, JSON.stringify(toMaxHeaders(headers)));
    });
}

/**
 * The same transport, parsed - this is what `client.ts` takes as its `HttpGet`.
 *
 * Two layers rather than one because the two callers genuinely differ: every API
 * call wants JSON, and the app-id/secret scrape (doc/PLAN.md, 3a) wants the web
 * player's HTML and JavaScript as TEXT. A single JSON-parsing transport would have
 * left the scrape reaching around it.
 */
export function createMaxTransport(ports: TransportPorts): HttpGet {
  const raw = createMaxHttp(ports);
  return async (url, headers) => {
    const body = await raw(url, headers);
    try {
      return JSON.parse(body) as unknown;
    } catch (e) {
      throw new Error(`qobuz: reply was not JSON (${(e as Error).message}): ${body.slice(0, 200)}`);
    }
  };
}

/**
 * Headers in maxurl's spelling, which is NOT the HTTP one.
 *
 * The refpage's own example is `["Content-Type=text/plain; charset=UTF-8"]`: an
 * `=`, not a `:`. A colon here is sent as part of the header NAME, and the server
 * then sees no `X-App-Id` at all - which comes back as a 400 that looks like a
 * signing bug.
 *
 * They travel as JSON rather than as loose atoms because Max splits a message on
 * spaces and a header value is allowed to contain them.
 */
export function toMaxHeaders(headers: Record<string, string>): string[] {
  return Object.entries(headers).map(([name, value]) => `${name}=${value}`);
}
