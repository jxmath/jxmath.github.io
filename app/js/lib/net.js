// Fetching for the built-in pages: straight to the source, and through the proxy when this network blocks that.
const TIMEOUT_MS = 10_000;

// a site that failed directly is asked through the proxy first from then on, so a blocked network doesn't cost a timeout per request
const blocked = new Set();
const hostOf = (url) => new URL(url).host;

async function get(url, read, { proxied = false } = {}) {
    const host = hostOf(url);
    if (!proxied && !blocked.has(host)) {
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
            if (!response.ok) throw new Error(`responded ${response.status}`);
            return await read(response);
        } catch (error) {
            // a site that answered with an error is up; only a failed connection or a CORS block means this network is in the way
            if (!(error instanceof TypeError) && error.name !== "TimeoutError") throw error;
            blocked.add(host);
        }
    }
    const { proxy } = await import("./proxy.js");
    return read(new Response(await proxy.fetchBlob(url)));
}

export const getJson = (url, options) => get(url, (response) => response.json(), options);
export const getText = (url, options) => get(url, (response) => response.text(), options);
export const getBuffer = (url, options) => get(url, (response) => response.arrayBuffer(), options);

/** An image that can't load directly is fetched through the proxy; `onFail` runs if that doesn't work either. */
export function proxiedImage(image, onFail) {
    const url = image.getAttribute("src");
    image.addEventListener("error", async () => {
        try {
            const { proxy } = await import("./proxy.js");
            const blob = URL.createObjectURL(await proxy.fetchImage(url));
            image.addEventListener("load", () => URL.revokeObjectURL(blob), { once: true });
            image.addEventListener("error", onFail, { once: true });
            image.src = blob;
        } catch {
            onFail();
        }
    }, { once: true });
}
