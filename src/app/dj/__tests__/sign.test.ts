import { createHash } from "node:crypto";
import { md5 } from "js-md5";
import { describe, expect, it } from "vitest";
import { FORMATS, favoritesPayload, fileUrlPayload, requestTs, signedParams } from "../qobuz/sign";

describe("qobuz request signing", () => {
  // The literal from qobuz-dj's own secret probe (`Client.test_secret`), which
  // calls track/getFileUrl with track 5966783 at quality 5. If this string ever
  // changes shape, every signed call starts returning 400 and nothing says why.
  it("builds the getFileUrl payload in the web player's field order", () => {
    expect(fileUrlPayload(5966783, FORMATS.mp3, 1700000000, "sec")).toBe("trackgetFileUrlformat_id5intentstreamtrack_id59667831700000000sec");
  });

  it("builds the favorites payload", () => {
    expect(favoritesPayload(1700000000, "sec")).toBe("favoritegetUserFavorites1700000000sec");
  });

  it("stamps the timestamp in SECONDS", () => {
    expect(requestTs(1700000000123)).toBe(1700000000);
  });

  it("puts ts and sig alongside the call's own parameters", () => {
    expect(signedParams({ track_id: 1, format_id: 6, intent: "stream" }, 42, "abc")).toEqual({
      request_ts: "42",
      request_sig: "abc",
      track_id: "1",
      format_id: "6",
      intent: "stream",
    });
  });
});

/**
 * The md5 the client is INJECTED with, checked against node's own.
 *
 * crypto.subtle has no md5 and a jweb page is a file:// origin without a secure
 * context anyway, so the hash is a dependency (js-md5, doc/PLAN.md 3b). A subtly
 * wrong md5 fails as an HTTP 400 that looks exactly like a signing-order bug, so
 * it is pinned here rather than trusted.
 */
describe("the injected md5", () => {
  it("agrees with node's crypto on a real signing payload", () => {
    const payload = fileUrlPayload(5966783, FORMATS.mp3, 1700000000, "sec");
    expect(md5(payload)).toBe(createHash("md5").update(payload, "utf8").digest("hex"));
  });

  it("hashes non-ASCII the same way, which a hand-rolled md5 usually does not", () => {
    const s = "trackgetFileUrl-Beyoncé-éè你好";
    expect(md5(s)).toBe(createHash("md5").update(s, "utf8").digest("hex"));
  });
});
