// What the proxy refuses to load: adult sites (always) and ads/trackers (a setting, on by default).
// Lists are HaGeZi's free ones (https://github.com/hagezi/dns-blocklists, GPL-3.0). A snapshot ships with the site, so
// blocking works on the very first visit even if GitHub is blocked; a newer copy is fetched in the background daily.
const UPSTREAM = "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/";
const LISTS = {
    porn: { file: "porn.txt.gz", remote: `${UPSTREAM}nsfw-onlydomains.txt`, min: 50_000 },
    ads: { file: "ads.txt.gz", remote: `${UPSTREAM}light-onlydomains.txt`, min: 30_000 },
};
const CACHE = "jx-lists-v1";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const WAIT_MS = 8000; // longest a request is held while the lists are still loading

// Caught even before the lists arrive, and for new mirrors the lists haven't seen yet.
const ADULT_NAME = /porn|xvideos|xnxx|xhamster|hentai|redtube|rule34|spankbang|chaturbate|onlyfans/;
const ADULT_TLD = /\.(xxx|porn|sex|adult)$/;

export function parseList(text) {
    const domains = new Set();
    for (const line of text.split("\n")) {
        const domain = line.trim().toLowerCase();
        if (domain && !domain.startsWith("#")) domains.add(domain);
    }
    return domains;
}

/** True when the host, or any parent domain of it, is in the set. */
export function listed(domains, host) {
    for (let name = host; name.includes("."); name = name.slice(name.indexOf(".") + 1)) {
        if (domains.has(name)) return true;
    }
    return false;
}

async function textOf(response) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    // some servers un-gzip on the way out, so go by the content rather than the file name
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new TextDecoder().decode(bytes);
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

export function createBlocklist() {
    const sets = { porn: new Set(), ads: new Set() };
    let loading;

    async function load(name) {
        const { file, remote, min } = LISTS[name];
        const cache = await globalThis.caches?.open(CACHE).catch(() => null);
        const saved = await cache?.match(remote);
        try {
            const response = saved ?? await fetch(new URL(`../../lists/${file}`, import.meta.url));
            if (!response.ok) throw new Error(`responded ${response.status}`);
            sets[name] = parseList(await textOf(response));
        } catch (error) {
            console.warn(`${name} blocklist didn't load: ${error.message}`);
        }
        if (saved && Date.now() - Number(saved.headers.get("x-jx-time")) < MAX_AGE_MS) return;
        // refresh behind the scenes: nothing waits for this
        fetch(remote, { signal: AbortSignal.timeout(30_000) }).then(async (response) => {
            if (!response.ok) return;
            const text = await response.text();
            const fresh = parseList(text);
            if (fresh.size < min) return; // truncated or an error page: keep what we have
            sets[name] = fresh;
            await cache?.put(remote, new Response(text, { headers: { "x-jx-time": String(Date.now()) } }));
        }).catch(() => {});
    }

    const start = () => (loading ??= Promise.all(Object.keys(LISTS).map(load)));

    return {
        start,
        ready: () => Promise.race([start(), new Promise((resolve) => setTimeout(resolve, WAIT_MS))]),
        /** "porn", "ads" or "" (allowed). */
        check(hostname) {
            const host = hostname.toLowerCase().replace(/\.$/, "");
            if (ADULT_NAME.test(host) || ADULT_TLD.test(host) || listed(sets.porn, host)) return "porn";
            return listed(sets.ads, host) ? "ads" : "";
        },
    };
}
