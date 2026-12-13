// The tunnel bypasses the browser's HTTP cache, so without this every visit downloads every script, font and game
// file again. Only responses the site itself marks as cacheable static files are kept.
import { header } from "./filter.js";

export const PROXY_CACHE = "jx-proxy-v1";
const STATIC_TYPE = /^(image\/|font\/|audio\/|text\/(css|javascript)|application\/(javascript|x-javascript|wasm|font|x-font|octet-stream))/i;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_ENTRIES = 500;
const MAX_AGE_S = 7 * 24 * 60 * 60;

/** How many seconds a response may be reused for; 0 means never. */
export function lifetime(response, requestHeaders) {
    const control = header(response.headers, "cache-control").toLowerCase();
    if (response.status !== 200 || /no-store|no-cache|private/.test(control)) return 0;
    if (header(response.headers, "set-cookie") || !STATIC_TYPE.test(header(response.headers, "content-type"))) return 0;
    if (header(response.headers, "vary").split(",").some((name) => !/^(\s*|\s*accept-encoding\s*|\s*user-agent\s*)$/i.test(name))) return 0;
    if (header(requestHeaders, "cookie") && !/public|immutable/.test(control)) return 0;
    return Math.min(Number(control.match(/max-age=(\d+)/)?.[1] ?? 0), MAX_AGE_S);
}

async function readCapped(stream) {
    const reader = stream.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return new Blob(chunks);
        size += value.byteLength;
        if (size > MAX_BYTES) { reader.cancel(); return null; }
        chunks.push(value);
    }
}

export function cached(Transport, { storage = globalThis.caches } = {}) {
    let opened;
    const open = () => (opened ??= storage?.open(PROXY_CACHE).catch(() => null));
    let writes = 0;

    async function store(cache, key, stream, meta, expires) {
        const blob = await readCapped(stream);
        if (!blob) return;
        await cache.put(key, new Response(blob, { headers: { "x-jx-meta": encodeURIComponent(JSON.stringify(meta)), "x-jx-expires": String(expires) } }));
        if ((writes += 1) % 50) return;
        const keys = await cache.keys();
        await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES)).map((entry) => cache.delete(entry)));
    }

    return class extends Transport {
        async request(remote, method, body, headers, signal) {
            const cache = method === "GET" && !body && !header(headers, "range") && !header(headers, "authorization") ? await open() : null;
            if (!cache) return super.request(remote, method, body, headers, signal);

            const key = remote.href.split("#")[0];
            const reload = /no-cache|no-store/i.test(header(headers, "cache-control"));
            const hit = reload ? null : await cache.match(key).catch(() => null);
            if (hit && Number(hit.headers.get("x-jx-expires")) > Date.now()) {
                const meta = JSON.parse(decodeURIComponent(hit.headers.get("x-jx-meta")));
                return { ...meta, body: hit.body };
            }

            const response = await super.request(remote, method, body, headers, signal);
            const seconds = lifetime(response, headers);
            if (!seconds || !response.body) return response;
            const [forPage, forCache] = response.body.tee();
            const meta = { status: response.status, statusText: response.statusText, headers: response.headers };
            store(cache, key, forCache, meta, Date.now() + seconds * 1000).catch(() => {}); // a full disk changes nothing
            return { ...response, body: forPage };
        }
    };
}
