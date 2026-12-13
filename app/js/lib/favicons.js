// Favicons for any site: the page's own declared icon, /favicon.ico, then a public icon service,
// all fetched through the proxy transport. Results are shrunk and cached on this device.
import { proxy } from "./proxy.js";
import { read, write } from "./store.js";
import { hostOf, originOf } from "./url.js";

const KEY = "favicons";
const MAX_ENTRIES = 150;
const SIZE = 64;

const memory = new Map(Object.entries(read(KEY, {})));
const inflight = new Map();
let saveTimer = 0;

function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        while (memory.size > MAX_ENTRIES) memory.delete(memory.keys().next().value);
        write(KEY, Object.fromEntries(memory));
    }, 800);
}

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
});

// Shrinks to a small PNG so a few hundred icons never crowd out localStorage.
async function shrink(blob) {
    const url = URL.createObjectURL(blob);
    try {
        const image = await new Promise((resolve, reject) => {
            const element = new Image();
            element.onload = () => resolve(element);
            element.onerror = reject;
            element.src = url;
        });
        const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
        canvas.getContext("2d").drawImage(image, 0, 0, SIZE, SIZE);
        return canvas.toDataURL("image/png");
    } catch {
        if (blob.size < 20000) return blobToDataUrl(blob);
        throw new Error("undecodable icon");
    } finally {
        URL.revokeObjectURL(url);
    }
}

async function resolveIcon(url, hint) {
    const origin = originOf(url);
    const candidates = [hint, `${origin}/favicon.ico`, `https://www.google.com/s2/favicons?domain=${hostOf(url)}&sz=64`].filter(Boolean);
    for (const candidate of candidates) {
        try {
            return await shrink(await proxy.fetchImage(candidate));
        } catch { /* try the next source */ }
    }
    return "";
}

export const cachedFavicon = (url) => memory.get(originOf(url)) ?? "";

/** An icon that can be shown immediately: the cached one if we have it, otherwise a direct icon-service URL. */
export const quickFavicon = (url) => cachedFavicon(url) || `https://www.google.com/s2/favicons?domain=${hostOf(url)}&sz=64`;

/** Resolves to a data: URL for the site's icon, or "" when none could be found. `hint` is a page-declared icon URL. */
export function faviconFor(url, hint = "") {
    const origin = originOf(url);
    if (!origin) return Promise.resolve("");
    if (memory.has(origin)) return Promise.resolve(memory.get(origin));
    if (!inflight.has(origin)) {
        inflight.set(origin, resolveIcon(url, hint).then((icon) => {
            if (icon) { memory.set(origin, icon); persist(); }
            return icon;
        }).finally(() => inflight.delete(origin)));
    }
    return inflight.get(origin);
}

/** Reads the icon a loaded page declares, as an absolute URL. */
export function declaredIcon(doc, baseUrl) {
    try {
        const link = doc.querySelector('link[rel~="icon"], link[rel="shortcut icon"]');
        const href = link?.getAttribute("href");
        return href ? new URL(href, baseUrl).href : "";
    } catch {
        return "";
    }
}
