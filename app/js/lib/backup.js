// Export and import: everything you made or saved, in one file, to survive a wiped Chromebook or a new domain.
// Proxied sites keep their data in this origin, localStorage under "host@key" and IndexedDB as "origin@name".
// Only game hosts are copied, so a backup never carries site logins, and restoring one can't write anywhere else.
import { read } from "./store.js";

const SITE_KEYS = ["settings", "history", "extensions", "watchList", "musicLikes", "musicPlaylists", "musicSaved", "wispServers", "gameFavorites", "gameRecent", "gameCopies", "customCloak", "tabCloak"];
const GAME_DOMAINS = ["selenite.cc", "truffled.lol", "wasm.rip", "gn-math.dev"];
const LOGIN_HOSTS = /(^|\.)(discord|google|youtube|instagram|tiktok|spotify|twitch|microsoft|github|roblox)\.(com|tv)$/; // never restored, whatever a file says
const ASSET_CACHES = /UnityCache|cache/i; // downloaded game files, not progress: large and fetched again anyway

/** The hosts games run on: the known sources, plus wherever the cached catalog points. */
export function gameHosts() {
    const hosts = new Set(["cdn.jsdelivr.net", ...GAME_DOMAINS]);
    for (const source of ["gn-math", "selenite", "truffled", "wasm.rip"]) {
        for (const game of read(`games:${source}`, null)?.games ?? []) {
            try { hosts.add(new URL(game.url).host); } catch { /* not an address */ }
        }
    }
    return hosts;
}

const isGameHost = (host, hosts) => hosts.has(host) || GAME_DOMAINS.some((domain) => host.endsWith(`.${domain}`));
const isGameKey = (key, hosts) => key.includes("@") && isGameHost(key.slice(0, key.indexOf("@")), hosts);

function isGameDatabase(name, hosts) {
    const match = name.match(/^(https?:\/\/[^/@]+)@(.*)$/s);
    if (!match || ASSET_CACHES.test(match[2])) return false;
    try { return isGameHost(new URL(match[1]).host, hosts); } catch { return false; }
}

// ---------- values: IndexedDB holds binary data and dates, which JSON would destroy ----------

function toBase64(bytes) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
}
const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

export async function encode(value) {
    if (value === undefined) return { $: "u" };
    if (typeof value === "bigint") return { $: "n", v: String(value) };
    if (typeof value === "number") return Number.isFinite(value) ? value : { $: "f", v: String(value) };
    if (value === null || typeof value !== "object") return value;
    if (value instanceof Date) return { $: "d", v: value.getTime() };
    if (value instanceof ArrayBuffer) return { $: "b", v: toBase64(new Uint8Array(value)) };
    if (ArrayBuffer.isView(value)) return { $: "t", c: value.constructor.name, v: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
    if (value instanceof Blob) return { $: "B", m: value.type, v: toBase64(new Uint8Array(await value.arrayBuffer())) };
    if (value instanceof Map) return { $: "M", v: await encode([...value]) };
    if (value instanceof Set) return { $: "S", v: await encode([...value]) };
    if (Array.isArray(value)) return Promise.all(value.map(encode));
    return { $: "o", v: await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await encode(item)])) };
}

const VIEWS = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array, DataView };

export function decode(value) {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(decode);
    switch (value.$) {
        case "u": return undefined;
        case "n": return BigInt(value.v);
        case "f": return Number(value.v);
        case "d": return new Date(value.v);
        case "b": return fromBase64(value.v).buffer;
        case "t": return new VIEWS[value.c](fromBase64(value.v).buffer);
        case "B": return new Blob([fromBase64(value.v)], { type: value.m });
        case "M": return new Map(decode(value.v));
        case "S": return new Set(decode(value.v));
        default: return Object.fromEntries(value.v.map(([key, item]) => [key, decode(item)]));
    }
}

// ---------- IndexedDB ----------

const done = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("a game is still open somewhere. close other JXMath tabs and try again."));
});

async function dumpDatabase(name) {
    const db = await done(indexedDB.open(name));
    try {
        const stores = [];
        for (const storeName of db.objectStoreNames) {
            const store = db.transaction(storeName).objectStore(storeName);
            const { keyPath, autoIncrement } = store;
            const indexes = [...store.indexNames].map((index) => {
                const { keyPath: path, unique, multiEntry } = store.index(index);
                return { name: index, keyPath: path, unique, multiEntry };
            });
            const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
            stores.push({ name: storeName, keyPath, autoIncrement, indexes, records: await Promise.all(keys.map(async (key, i) => [await encode(key), await encode(values[i])])) });
        }
        return { name, version: db.version, stores };
    } finally {
        db.close();
    }
}

async function restoreDatabase({ name, version, stores }) {
    const records = stores.map((store) => store.records.map(([key, value]) => [decode(key), decode(value)]));
    // keep a database that already has the right shape; rebuild it otherwise
    const existing = (await indexedDB.databases()).find((db) => db.name === name);
    if (existing) {
        const db = await done(indexedDB.open(name));
        const fits = db.version === version && stores.every((store) => db.objectStoreNames.contains(store.name));
        db.close();
        if (!fits) await done(indexedDB.deleteDatabase(name));
    }
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => {
        for (const { name: storeName, keyPath, autoIncrement, indexes } of stores) {
            const store = request.result.createObjectStore(storeName, { keyPath, autoIncrement });
            for (const index of indexes) store.createIndex(index.name, index.keyPath, { unique: index.unique, multiEntry: index.multiEntry });
        }
    };
    const db = await done(request);
    try {
        if (!stores.length) return;
        const transaction = db.transaction(stores.map((store) => store.name), "readwrite");
        const finished = new Promise((resolve, reject) => {
            transaction.oncomplete = resolve;
            transaction.onabort = () => reject(transaction.error);
        });
        stores.forEach(({ name: storeName, keyPath }, i) => {
            const store = transaction.objectStore(storeName);
            store.clear();
            for (const [key, value] of records[i]) keyPath === null ? store.put(value, key) : store.put(value);
        });
        await finished;
    } finally {
        db.close();
    }
}

// ---------- the file ----------

/** Resolves to the backup as a gzipped Blob. */
export async function createBackup() {
    const hosts = gameHosts();
    const site = {};
    for (const key of SITE_KEYS) {
        const value = localStorage.getItem(key);
        if (value !== null) site[key] = value;
    }
    const saves = Object.fromEntries(Object.keys(localStorage).filter((key) => isGameKey(key, hosts)).map((key) => [key, localStorage.getItem(key)]));
    const databases = [];
    for (const { name } of await indexedDB.databases()) {
        if (!isGameDatabase(name, hosts)) continue;
        try { databases.push(await dumpDatabase(name)); } catch (error) { console.warn(`couldn't back up ${name}: ${error.message}`); }
    }
    const json = JSON.stringify({ app: "jxmath", version: 1, created: Date.now(), hosts: [...hosts], site, saves, databases });
    return new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
}

/** Reads a backup file; throws if it isn't one. */
export async function readBackup(file) {
    let data;
    try {
        data = JSON.parse(await new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))).text());
    } catch { /* not gzip, or not JSON */ }
    if (data?.app !== "jxmath" || data.version !== 1 || !data.site || !data.saves || !Array.isArray(data.databases)) {
        throw new Error("that isn't a JXMath export file");
    }
    return data;
}

// a file someone sent you shouldn't start running code: imported scripts arrive switched off
function disarm(text) {
    try {
        const data = JSON.parse(text);
        const own = new Set([...(data.custom ?? []), ...(data.installed ?? [])].map((item) => item.id));
        return JSON.stringify({ ...data, on: (data.on ?? []).filter((id) => !own.has(id)) });
    } catch {
        return "{}";
    }
}

/** Writes a backup into this browser. Anything the file doesn't mention is left alone. */
export async function restoreBackup(data) {
    // the backed-up catalog hosts let a fresh browser, which has no game list yet, take everything back
    const hosts = new Set([...gameHosts(), ...(data.hosts ?? []).filter((host) => !LOGIN_HOSTS.test(host))]);
    for (const key of SITE_KEYS) if (typeof data.site[key] === "string") localStorage.setItem(key, key === "extensions" ? disarm(data.site[key]) : data.site[key]);
    for (const [key, value] of Object.entries(data.saves)) if (isGameKey(key, hosts) && typeof value === "string") localStorage.setItem(key, value);
    for (const database of data.databases) if (isGameDatabase(database.name, hosts)) await restoreDatabase(database);
}

/** What a backup holds, in words, so people see what they're about to bring back. */
export function describeBackup(data) {
    const games = Object.keys(data.saves).length + data.databases.length;
    const made = data.created ? new Date(data.created).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
    return `${made ? `made ${made}, ` : ""}${games} game save${games === 1 ? "" : "s"} and your settings`;
}
