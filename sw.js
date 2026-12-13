// Routes proxied requests to the page-side Scramjet controller, and caches static files so repeat visits start fast.
importScripts("/controller/controller.sw.js");

const ASSETS = "jx-assets-v1";
const COVERS = "jx-covers-v1";
const KEEP = [ASSETS, COVERS, "jx-proxy-v1", "jx-lists-v1"]; // the last two belong to the proxy (see app/js/lib)
const ENGINE = /^\/(scramjet|controller|epoxy)\//; // big, rarely changing: served from cache, refreshed behind the scenes
const APP = /^\/(app\/(?!lists\/)|favicon\.svg$)/; // our own pages and code: always fresh when the network is quick
const NETWORK_WAIT_MS = 2500;
const MAX_COVERS = 1500;

addEventListener("activate", (event) => {
    event.waitUntil((async () => {
        for (const name of await caches.keys()) {
            if (name.startsWith("jx-") && !KEEP.includes(name)) await caches.delete(name);
        }
        await clients.claim();
    })());
});

addEventListener("fetch", (event) => {
    if ($scramjetController.shouldRoute(event)) {
        event.respondWith($scramjetController.route(event));
        return;
    }
    const { request } = event;
    if (request.method !== "GET" || request.headers.has("range")) return;

    const url = new URL(request.url);
    if (url.origin === location.origin) {
        if (ENGINE.test(url.pathname)) event.respondWith(staleWhileRevalidate(event));
        else if (APP.test(url.pathname)) event.respondWith(networkFirst(event));
    } else if (request.destination === "image") {
        event.respondWith(cachedCover(event));
    }
});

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
    const fresh = fetch(event.request).then((response) => { remember(cache, event.request, response); return response; });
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
