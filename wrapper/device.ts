/**
 * device.ts - the [js] half of this device: window replies, and the HTTP client.
 *
 * @m4l-jweb/wrapper carries the view -> window direction on its own: `sendToWindow`
 * from the device view lands on the window's [jweb], which is how every parameter
 * reaches the audio graph. Two things it does NOT carry are here.
 *
 * ES5 only, and gated by acorn at build time: var and function, no arrow, no let,
 * no template literal.
 */

/* ------------------------------------------------------------------ *
 * 1. The window -> device view direction
 *
 * A window's page emits bare selectors, the subpatcher tags them
 * `window <id> <selector> ...`, and the packaged core dispatches the ones it knows
 * (get_state, ui_ready, the param_* family) and hands everything else to this hook.
 *
 * Without it the deck window's reports do not fall silent, they fall on the FLOOR
 * and say so: 20 lines a second of
 *
 *     m4l-jweb: window deck sent unhandled 'dj_position'
 *
 * in the Max console, which is both the playhead never arriving in the device view
 * and the console being unusable for anything else.
 * ------------------------------------------------------------------ */

/**
 * `arguments` is `<windowId> <selector> <args...>`. Every payload in protocol.ts is
 * a single JSON string by design, but Max splits a symbol on spaces, so the args are
 * rejoined rather than indexed - `dj_failed` carries a human-readable reason and
 * that one really does contain spaces.
 *
 * NEVER `.apply` a host function. `outlet` is called at FIXED ARITY here because
 * spreading a variadic message through `.apply` corrupts the [js] engine and
 * crashes Live outright (../m4l-jweb/doc/MAX-FACTS.md).
 */
function onWindowMessage(): void {
	var windowId = String(arguments[0]);
	var selector = String(arguments[1]);
	var i;
	var parts: string[];

	if (selector === "dj_position" || selector === "dj_loaded" || selector === "dj_failed") {
		parts = [];
		for (i = 2; i < arguments.length; i++) parts.push(String(arguments[i]));
		outlet(0, selector, parts.join(" "));
		return;
	}

	// A window's page asking the device to make an HTTP request for it. See below.
	if (selector === "http_get") {
		httpGet(windowId, String(arguments[2]), String(arguments[3]), String(arguments[4]));
		return;
	}

	// [jweb]'s own page-load chatter. Known, uninteresting, and loud.
	if (selector === "onloadstart" || selector === "onloadend" || selector === "url" || selector === "title") return;

	post("qobuz-dj: window " + windowId + " sent unhandled '" + selector + "'\n");
}

/* ------------------------------------------------------------------ *
 * 2. HTTP, because the page has no way to make a request
 *
 * A [jweb] page loads from `file://`, which is a `null` Origin to every remote
 * host, and Qobuz sends no `Access-Control-Allow-Origin` that satisfies it - its
 * web player is same-origin and never needed one. Measured in Live: the request
 * leaves the machine (a `no-cors` fetch resolves opaque, XHR reaches readyState 4)
 * and Chromium withholds the response. See doc/ARCHITECTURE.md, "CORS".
 *
 * `[maxurl]` is libcurl. It sends no Origin header, no preflight, and CORS does not
 * exist for it.
 *
 * NO FILE IS WRITTEN. The library's `fetchToFile` sets `filename_out`, and Max's own
 * reference says that key is exactly what EMPTIES the response dictionary's `body`
 * (maxurl.maxref.xml: "If this is set, the 'body' key of the response dictionary
 * will be empty"). Omitting it hands the body back in the dict instead, which is
 * what every JSON call here wants. The AUDIO still goes to a file - a FLAC through a
 * Max dict is tens of megabytes of atoms - and it has to be on disk for the local
 * library anyway.
 * ------------------------------------------------------------------ */

/**
 * responseDictName -> who is waiting. One dict per request, so replies cannot cross
 * even though [maxurl] runs several at once.
 *
 * `windowId` is null for the DEVICE VIEW, which reaches this the other way: its
 * [jweb] output is untagged, so `http_get` arrives as a top-level message and its
 * reply goes out on outlet 0 rather than a window receive.
 */
var httpPending: { [dictName: string]: { windowId: string | null; requestId: string } } = {};
var httpSeq = 0;

/**
 * The DEVICE VIEW's entry point. `http_get <id> <url> <headers-json>`.
 *
 * Max dispatches a message on its FIRST WORD, so this function name IS the
 * selector. The device view has the same problem the windows do - it is the same
 * `file://` origin - so it gets the same transport.
 */
function http_get(requestId: string, url: string, headersJson: string): void {
	httpGet(null, String(requestId), String(url), String(headersJson));
}

/**
 * GET `url` and hand the raw body back to the page that asked.
 *
 * `headers` are `Name=Value` strings, which is maxurl's spelling and not the HTTP
 * one - the refpage's example is `["Content-Type=text/plain; charset=UTF-8"]`. A
 * colon here would be sent as part of the header NAME.
 */
function httpGet(windowId: string | null, requestId: string, url: string, headersJson: string): void {
	var headers: string[] = [];
	try {
		if (headersJson) headers = JSON.parse(headersJson);
	} catch (e) {
		post("qobuz-dj: http_get " + requestId + " - unparseable headers, sending none: " + headersJson + "\n");
	}

	var dictName = "qobuzdj_http_" + httpSeq;
	httpSeq++;

	var req = new Dict();
	req.set("url", url);
	req.set("http_method", "get");
	req.set("response_dict", dictName);
	// "none" is the default and it is the one we want: the body stays a raw string,
	// so the page runs the same JSON.parse it would have run on a fetch, and
	// qobuz/client.ts cannot tell which transport carried it.
	req.set("parse_type", "none");
	if (headers.length) req.set("headers", headers);

	httpPending[dictName] = { windowId: windowId, requestId: requestId };
	post("qobuz-dj: http_get " + requestId + " " + url + "\n");
	// Outlet 1 is the aux outlet; the "download" chain routes `maxurl` off it.
	outlet(1, "maxurl", "dictionary", req.name);
}

/**
 * maxurl answered. Return true to tell the packaged core this reply was ours - it
 * offers device-owned requests first precisely so they are not dropped in silence.
 *
 * A failure is REPORTED, never thrown away: maxurl reports a filesystem or transport
 * failure as status 200 with an `error` key, so the error is checked before the
 * status and the status before the body.
 */
function onMaxurlReply(dictName: string): boolean {
	var waiting = httpPending[dictName];
	if (!waiting) return false;
	delete httpPending[dictName];

	var status = 0;
	var body = "";
	var error = "";
	try {
		var d = new Dict(dictName);
		status = Number(d.get("status"));
		error = d.get("error") ? String(d.get("error")) : "";
		body = d.get("body") ? String(d.get("body")) : "";
	} catch (e) {
		error = "wrapper could not read the response dict: " + (e as Error).message;
	}

	post("qobuz-dj: http_get " + waiting.requestId + " -> status " + status + ", " + body.length + " chars" + (error ? ", error " + error : "") + "\n");

	// ONE symbol carries the whole reply, for the reason protocol.ts gives: Max
	// splits a message on spaces, and a body reassembled by position on the far side
	// is a contract that breaks the first time a field moves.
	var reply = JSON.stringify({ id: waiting.requestId, status: status, error: error, body: body });
	if (waiting.windowId === null) outlet(0, "http_get_done", reply);
	else messnamed("window-read-" + waiting.windowId, "http_get_done", reply);
	return true;
}
