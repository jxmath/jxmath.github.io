// Game artwork comes from several hosts, and school filters block some of them. Each cover is tried directly first, then
// through the proxy; only when every copy of it fails does the card fall back to showing the game's name.
import { proxy } from "./proxy.js";

const STALL_MS = 8000; // a filtered host often never answers at all
const PARALLEL = 6; // proxied downloads share one tunnel
const COVERS = "jx-covers-v1"; // the service worker answers from this cache

let active = 0;
const queue = [];
async function inTurn(task) {
    if (active >= PARALLEL) await new Promise((resolve) => queue.push(resolve));
    else active += 1;
    try {
        return await task();
    } finally {
        const next = queue.shift();
        if (next) next();
        else active -= 1;
    }
}

/** jsDelivr refuses some large GitHub repositories, so their files are also asked for from GitHub itself. */
export function mirrors(url) {
    const match = url.match(/^https:\/\/cdn\.jsdelivr\.net\/gh\/([^/]+)\/([^/@]+)@([^/]+)\/(.+)$/);
    if (!match) return [url];
    const [, owner, repo, ref, path] = match;
    return [url, `https://raw.githubusercontent.com/${owner}/${repo}/${ref === "latest" ? "HEAD" : ref}/${path}`];
}

async function viaProxy(url) {
    const blob = await inTurn(() => proxy.fetchImage(url));
    const cache = await globalThis.caches?.open(COVERS).catch(() => null);
    cache?.put(url, new Response(blob, { headers: { "content-type": blob.type } })).catch(() => {});
    return URL.createObjectURL(blob);
}

export function loadCover(image, card, game) {
    const urls = [...new Set([game.cover, ...(game.covers ?? [])].filter(Boolean).flatMap(mirrors))];
    const attempts = [...urls.map((url) => () => url), ...urls.map((url) => () => viaProxy(url))];
    let step = 0;
    let timer = 0;
    let blobUrl = "";
    let visible = false;

    const release = () => { if (blobUrl) URL.revokeObjectURL(blobUrl); blobUrl = ""; };

    async function next() {
        clearTimeout(timer);
        release();
        const attempt = attempts[step];
        const current = (step += 1);
        if (!attempt) {
            observer.disconnect();
            card.classList.remove("skeleton");
            card.classList.add("no-cover");
            return;
        }
        try {
            const src = await attempt();
            if (current !== step) return;
            if (src.startsWith("blob:")) blobUrl = src;
            image.src = src;
            if (visible) arm();
        } catch {
            if (current === step) next();
        }
    }

    // the stall clock only runs for covers on screen: a lazy image further down hasn't been asked for yet
    function arm() {
        clearTimeout(timer);
        if (!image.complete || !image.naturalWidth) timer = setTimeout(next, STALL_MS);
    }

    const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) arm();
        else clearTimeout(timer);
    });
    observer.observe(card);

    image.addEventListener("load", () => {
        clearTimeout(timer);
        observer.disconnect();
        card.classList.remove("skeleton");
        release();
    });
    image.addEventListener("error", next);
    next();
}
