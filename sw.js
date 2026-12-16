// Routes proxied requests to the page-side Scramjet controller, and caches static files so repeat visits start fast.
importScripts("/controller/controller.sw.js");

const ASSETS = "jx-assets-v3";
const COVERS = "jx-covers-v1";
const KEEP = [ASSETS, COVERS, "jx-proxy-v1", "jx-lists-v1"]; // the last two belong to the proxy (see app/js/lib)
const ENGINE = /^\/(scramjet|controller|epoxy)\//; // big, rarely changing: served from cache, refreshed behind the scenes
const APP = /^\/(app\/(?!lists\/)|favicon\.svg$)/; // our own pages and code: always fresh when the network is quick
const NETWORK_WAIT_MS = 2500;
const MAX_COVERS = 1500;
const PROXIED = /^\/~\/sj\//;
const PROXIED_PAGE = /^(\/~\/sj\/[^/]+\/[^/]+\/)(.+)$/;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let reviving = null;

addEventListener("activate", (event) => {
    event.waitUntil((async () => {
        for (const name of await caches.keys()) {
            if (name.startsWith("jx-") && !KEEP.includes(name)) await caches.delete(name);
        }
        await clients.claim();
    })());
});

addEventListener("fetch", (event) => {
    const { request } = event;
    const url = new URL(request.url);
    const sameOrigin = url.origin === location.origin;
    // Anything under /~/sj/ belongs to the proxy, even right after the browser restarted this worker and it has
    // forgotten every tab. Letting it reach the network is what produced the random 404 pages.
    if ((sameOrigin && PROXIED.test(url.pathname)) || $scramjetController.shouldRoute(event)) {
        event.respondWith(routeProxied(event));
        return;
    }
    const escaped = sameOrigin && request.mode === "navigate" && escapedNavigation(request, url);
    if (escaped) {
        event.respondWith(Response.redirect(escaped));
        return;
    }
    if (request.method !== "GET" || request.headers.has("range")) return;

    if (sameOrigin) {
        if (ENGINE.test(url.pathname)) event.respondWith(staleWhileRevalidate(event));
        else if (APP.test(url.pathname)) event.respondWith(networkFirst(event));
    } else if (request.destination === "image") {
        event.respondWith(cachedCover(event));
    }
});

// A proxied page sometimes sends the frame to "/something" on our own origin. Put it back on the site it meant.
function escapedNavigation(request, url) {
    if (!request.referrer || APP.test(url.pathname)) return "";
    try {
        const from = new URL(request.referrer);
        const match = from.origin === location.origin && from.pathname.match(PROXIED_PAGE);
        if (!match) return "";
        const real = new URL(url.pathname + url.search, decodeURIComponent(match[2]));
        return new URL(match[1] + encodeURIComponent(real.href), location.origin).href;
    } catch {
        return "";
    }
}

async function waitForRoute(event, ms) {
    for (let waited = 0; waited < ms && !$scramjetController.shouldRoute(event); waited += 50) await sleep(50);
    return $scramjetController.shouldRoute(event);
}

// The controller asks open pages to reconnect when this worker starts. If that hasn't landed, ask once more,
// including pages this worker doesn't control yet (after a hard refresh).
function revive() {
    reviving ??= clients.matchAll({ type: "window", includeUncontrolled: true })
        .then((windows) => windows.forEach((client) => client.postMessage({ $controller$swrevive: {} })))
        .finally(() => setTimeout(() => { reviving = null; }, 3000));
    return reviving;
}

async function routeProxied(event) {
    if (!(await waitForRoute(event, 1000))) {
        await revive();
        if (!(await waitForRoute(event, 4000))) return lostPage(event.request);
    }
    const response = await $scramjetController.route(event);
    if (response.status === 500 && event.request.mode === "navigate") {
        const body = await response.clone().text();
        if (body.startsWith("Internal Service Worker Error")) return lostPage(event.request);
    }
    return response;
}

// Shown only when no tab can serve the address any more. The browser spots the marker and reloads it by itself.
function lostPage(request) {
    if (request.mode !== "navigate") return new Response("", { status: 503 });
    // opened in a normal browser tab (a shared or bookmarked proxy link): open the real address in the app instead
    const match = request.destination === "document" && new URL(request.url).pathname.match(PROXIED_PAGE);
    if (match) return Response.redirect(new URL(`/app/index.html?q=${encodeURIComponent(decodeURIComponent(match[2]))}`, location.origin).href);
    return new Response(`<!doctype html><meta charset="utf-8"><meta name="jx-lost" content="1"><title>reconnecting</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:12px;background:#11131c;color:#c9d0ee;font:16px system-ui,sans-serif;text-align:center}button{padding:10px 24px;border:0;border-radius:999px;background:#c4c3f6;color:#14152a;font:inherit;cursor:pointer}</style>
<p>the proxy lost this page</p><button onclick="location.reload()">try again</button>`, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

const remember = (cache, request, response) => response.ok && cache.put(request, response.clone());

async function staleWhileRevalidate(event) {
    const cache = await caches.open(ASSETS);
    const cached = await cache.match(event.request);
    const fresh = fetch(event.request).then((response) => { remember(cache, event.request, response); return response; });
    if (!cached) return fresh;
    event.waitUntil(fresh.catch(() => {}));
    return cached;
}

// The network wins when it answers in time, so a deploy shows up straight away; a slow or dead network falls back to the cache.
async function networkFirst(event) {
    const cache = await caches.open(ASSETS);
    // "no-cache" makes the browser ask the server whether its copy is current, so a page and its css and scripts always come from the same deploy
    const fresh = fetch(event.request.url, { cache: "no-cache", credentials: "same-origin" }).then((response) => { remember(cache, event.request, response); return response; });
    event.waitUntil(fresh.catch(() => {}));
    try {
        return await Promise.race([fresh, new Promise((_, reject) => setTimeout(reject, NETWORK_WAIT_MS))]);
    } catch {
        return (await cache.match(event.request)) ?? fresh;
    }
}

// Game covers and icons from other sites. Only CORS-readable responses are stored (opaque ones cost far more quota).
async function cachedCover(event) {
    const cache = await caches.open(COVERS);
    const hit = await cache.match(event.request.url);
    if (hit) return hit;
    try {
        const response = await fetch(event.request.url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
        if (response.ok) {
            event.waitUntil(cache.put(event.request.url, response.clone()).then(() => trim(cache)));
            return response;
        }
    } catch { /* the host doesn't allow CORS: load it normally below */ }
    return fetch(event.request);
}

async function trim(cache) {
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_COVERS)).map((key) => cache.delete(key)));
}
