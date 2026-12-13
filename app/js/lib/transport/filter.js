// The one place every proxied request passes through, so blocking here covers pages, frames, scripts and redirects.
const HTML = "text/html; charset=utf-8";
const PIXEL = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (char) => char.charCodeAt(0));

export const header = (headers, name) => headers?.find(([key]) => key.toLowerCase() === name)?.[1] ?? "";

const reply = (status, type, body) => ({
    status,
    statusText: status === 200 ? "OK" : "Forbidden",
    headers: [["content-type", type], ["cache-control", "no-store"], ["access-control-allow-origin", "*"]],
    body: new Response(body).body,
});

const BLOCK_PAGE = `<!doctype html><meta charset="utf-8"><meta name="jx-blocked" content="porn"><meta name="viewport" content="width=device-width, initial-scale=1"><title>taz blocked this request</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:12px;padding:24px;background:#11131c;color:#c9d4f2;font:18px system-ui,sans-serif;text-align:center}
h1{margin:0;color:#c9c8f5;font-size:clamp(1.8rem,5vw,2.8rem)}p{margin:0;max-width:60ch;color:#9aa0bd;text-wrap:balance}</style>
<h1>taz blocked this request</h1><p>yo dude stop fucking gooning on your school chromebook 😭</p>`;

const AD_PAGE = `<!doctype html><meta charset="utf-8"><meta name="jx-blocked" content="ads"><title>ad blocked</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;color:#7d849c;font:12px system-ui,sans-serif}</style>ad blocked`;

/** An empty stand-in of the right kind, so the page that asked for an ad carries on instead of throwing. */
function stub(remote, headers) {
    const accept = header(headers, "accept");
    if (accept.startsWith("text/html")) return reply(200, HTML, AD_PAGE);
    if (accept.startsWith("image/")) return reply(200, "image/gif", PIXEL);
    if (accept.startsWith("text/css")) return reply(200, "text/css", "");
    if (/\.json$/i.test(remote.pathname)) return reply(200, "application/json", "{}");
    return reply(200, "text/javascript", "");
}

// Search engines serve adult thumbnails from their own domains, which no list can block, so ask for safe results.
const SAFE_SEARCH = [
    [/(^|\.)duckduckgo\.com$/, (url) => (/^\/(i|v)\.js$/.test(url.pathname) ? ["p", "1"] : ["kp", "1"])],
    [/(^|\.)google\.[a-z.]+$/, (url) => url.pathname === "/search" && ["safe", "active"]],
    [/(^|\.)bing\.com$/, (url) => /search/.test(url.pathname) && ["adlt", "strict"]],
    [/^search\.brave\.com$/, () => ["safesearch", "strict"]],
];

export function safeSearch(remote) {
    if (!remote.searchParams.has("q")) return remote;
    const param = SAFE_SEARCH.find(([host]) => host.test(remote.hostname))?.[1](remote);
    if (!param || remote.searchParams.get(param[0]) === param[1]) return remote;
    const url = new URL(remote);
    url.searchParams.set(...param);
    return url;
}

export function filtered(Transport, { blocklist, adsEnabled = () => true, onAdBlocked = () => {} }) {
    return class extends Transport {
        async request(remote, method, body, headers, signal) {
            await blocklist.ready();
            const verdict = blocklist.check(remote.hostname);
            if (verdict === "porn") return reply(403, HTML, BLOCK_PAGE);
            if (verdict === "ads" && adsEnabled()) {
                onAdBlocked();
                return stub(remote, headers);
            }
            return super.request(safeSearch(remote), method, body, headers, signal);
        }

        connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
            const verdict = blocklist.check(new URL(url).hostname);
            if (verdict === "porn" || (verdict === "ads" && adsEnabled())) {
                setTimeout(() => onclose(1008, "blocked"), 0);
                return [() => {}, () => {}];
            }
            return super.connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror);
        }
    };
}
