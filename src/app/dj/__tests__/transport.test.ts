import { describe, expect, it, vi } from "vitest";
import { createMaxHttp, createMaxTransport, toMaxHeaders, type HttpReply } from "../qobuz/transport";

/**
 * A fake Max: it records what the page sent and lets a test answer it.
 *
 * Both ends of the round trip are driven directly, so every branch below is proven
 * with no Live, no [maxurl] and no network. What CANNOT be proven here is that Max
 * spells the reply the way this fake does - that is `wrapper/device.ts`, and it
 * needs Live.
 */
function fakeMax(parse = true) {
  const sent: Array<{ id: string; url: string; headers: string[] }> = [];
  let handler: ((raw: unknown) => void) | null = null;

  const make = parse ? createMaxTransport : createMaxHttp;
  const get = make({
    send: (_selector, id, url, headersJson) => sent.push({ id, url, headers: JSON.parse(headersJson) as string[] }),
    receive: (_selector, fn) => (handler = fn),
    timeoutMs: 50,
  });

  return {
    get,
    sent,
    /** Answer the request at `index` the way the wrapper would. */
    reply: (index: number, partial: Partial<HttpReply>) => handler?.(JSON.stringify({ id: sent[index].id, status: 200, error: "", body: "{}", ...partial })),
    raw: (s: string) => handler?.(s),
  };
}

describe("the [maxurl] transport", () => {
  it("resolves with the parsed body", async () => {
    const max = fakeMax();
    const p = max.get("https://www.qobuz.com/api.json/0.2/track/search?query=x", {});
    max.reply(0, { body: '{"tracks":{"total":3}}' });
    expect(await p).toEqual({ tracks: { total: 3 } });
  });

  it("answers requests out of order, because maxurl runs several at once", async () => {
    const max = fakeMax();
    const first = max.get("https://example.test/1", {});
    const second = max.get("https://example.test/2", {});
    max.reply(1, { body: '{"n":2}' });
    max.reply(0, { body: '{"n":1}' });
    expect(await second).toEqual({ n: 2 });
    expect(await first).toEqual({ n: 1 });
  });

  // maxurl reports a transport or filesystem failure as status 200 WITH an error
  // key, so a 200 is not on its own a success and the error has to be read first.
  it("rejects on maxurl's error even when the status is 200", async () => {
    const max = fakeMax();
    const p = max.get("https://example.test/", {});
    max.reply(0, { status: 200, error: "Couldn't resolve host name" });
    await expect(p).rejects.toThrow("Couldn't resolve host name");
  });

  // Qobuz puts its own message in the body of a 4xx, and it is the only thing that
  // tells a bad app id from a bad signature from an expired token.
  it("rejects on a non-2xx and keeps the body, which is where qobuz says why", async () => {
    const max = fakeMax();
    const p = max.get("https://example.test/", {});
    max.reply(0, { status: 400, body: '{"message":"Invalid Request Signature"}' });
    await expect(p).rejects.toThrow("Invalid Request Signature");
  });

  it("rejects when the body is not JSON, rather than throwing inside the handler", async () => {
    const max = fakeMax();
    const p = max.get("https://example.test/", {});
    max.reply(0, { body: "<html>maintenance</html>" });
    await expect(p).rejects.toThrow("not JSON");
  });

  // A reply that cannot be parsed cannot be matched to a request either, so there is
  // nobody to reject. It must not take the inlet handler down with it.
  it("survives a reply it cannot parse, and still answers the next one", async () => {
    const max = fakeMax();
    const p = max.get("https://example.test/", {});
    expect(() => max.raw("not json at all")).not.toThrow();
    max.reply(0, { body: '{"ok":true}' });
    expect(await p).toEqual({ ok: true });
  });

  it("times out rather than stranding the caller", async () => {
    vi.useFakeTimers();
    try {
      const max = fakeMax();
      const p = max.get("https://example.test/", {});
      const assertion = expect(p).rejects.toThrow("no answer from Max");
      await vi.advanceTimersByTimeAsync(51);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("maxurl header spelling", () => {
  // The refpage's own example is "Content-Type=text/plain; charset=UTF-8". A colon
  // is sent as part of the header NAME, so the server sees no X-App-Id at all and
  // answers 400 - which looks exactly like a signing bug.
  it("joins with = and not :", () => {
    expect(toMaxHeaders({ "X-App-Id": "123456789", "X-User-Auth-Token": "abc" })).toEqual(["X-App-Id=123456789", "X-User-Auth-Token=abc"]);
  });

  it("is empty for no headers, so the wrapper can skip the key", () => {
    expect(toMaxHeaders({})).toEqual([]);
  });
});

describe("the raw layer, which the app-id scrape needs", () => {
  // The Qobuz web player bundle is JavaScript, not JSON. A single JSON-parsing
  // transport would have left doc/PLAN.md's 3a scrape reaching around it.
  it("hands back the body as text, unparsed", async () => {
    const max = fakeMax(false);
    const p = max.get("https://play.qobuz.com/login", {});
    max.reply(0, { body: '<script src="/resources/7.1.3-b019/bundle.js"></script>' });
    expect(await p).toContain("bundle.js");
  });

  it("still rejects a non-2xx, so a 404 page is never mistaken for content", async () => {
    const max = fakeMax(false);
    const p = max.get("https://play.qobuz.com/nope", {});
    max.reply(0, { status: 404, body: "not found" });
    await expect(p).rejects.toThrow("HTTP 404");
  });
});
