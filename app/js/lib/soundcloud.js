// Music from SoundCloud's own web API. It needs no account: the site publishes the key its pages use,
// we read it the same way they do, and every request goes direct or through the proxy when the network blocks it.
import { getBuffer, getJson, getText } from "./net.js";
import { read, write } from "./store.js";

const SITE = "https://soundcloud.com/";
const API = "https://api-v2.soundcloud.com";
const KEY_LIFE_MS = 6 * 60 * 60 * 1000;
const AHEAD = 4; // segments fetched at once

// ---------- the key the site's own pages use ----------

let pending = null;

async function findKey() {
    const home = await getText(SITE);
    const scripts = [...home.matchAll(/<script[^>]+src="(https:\/\/[^"]+\.js)"/g)].map((match) => match[1]);
    // the key sits in one of the last few bundles
    for (const url of scripts.reverse().slice(0, 8)) {
        try {
            const code = await getText(url);
            const key = code.match(/client_id\s*[:=]\s*"([A-Za-z0-9]{32})"/)?.[1] ?? code.match(/[?&]client_id=([A-Za-z0-9]{32})/)?.[1];
            if (key) return key;
        } catch { /* try the next bundle */ }
    }
    throw new Error("couldn't get a key from soundcloud");
}

function clientId(fresh = false) {
    const saved = read("scKey", null);
    if (!fresh && saved && Date.now() - saved.at < KEY_LIFE_MS) return Promise.resolve(saved.key);
    pending ??= findKey().then((key) => {
        write("scKey", { key, at: Date.now() });
        return key;
    }).finally(() => { pending = null; });
    return pending;
}

async function api(path, params = {}) {
    const ask = async (fresh) => {
        const query = new URLSearchParams({ ...params, client_id: await clientId(fresh) });
        return getJson(`${API}/${path}?${query}`);
    };
    try {
        return await ask(false);
    } catch (error) {
        // a key that stopped working is replaced once
        if (!/\b(401|403)\b/.test(error.message)) throw error;
        return ask(true);
    }
}

// ---------- songs, artists and playlists ----------

const bigger = (url) => (url ? url.replace("-large.", "-t500x500.") : "");

const protocolOf = (transcoding) => transcoding.format?.protocol;

/** The best way to play a song that we can handle, or null when it only has previews or encrypted streams. */
function pickStream(track) {
    const options = (track.media?.transcodings ?? []).filter((item) => !item.snipped && ["progressive", "hls"].includes(protocolOf(item)));
    const supported = options.filter((item) => protocolOf(item) === "progressive" || window.MediaSource?.isTypeSupported(item.format.mime_type));
    const rank = (item) => (protocolOf(item) === "progressive" ? 0 : item.preset.startsWith("aac") ? 1 : item.preset.startsWith("mp3") ? 2 : 3);
    return supported.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

const streamOf = (track) => {
    const chosen = pickStream(track);
    return chosen && { url: chosen.url, mime: chosen.format.mime_type, hls: protocolOf(chosen) === "hls", auth: track.track_authorization };
};

const trackFrom = (track) => ({
    id: `sc:${track.id}`,
    source: "soundcloud",
    title: track.title,
    artist: track.user?.username ?? "unknown",
    artistId: track.user?.id ?? "",
    art: bigger(track.artwork_url ?? track.user?.avatar_url),
    duration: Math.round((track.full_duration ?? track.duration ?? 0) / 1000),
    // only what's needed to start it later; the signed link itself is asked for at play time
    stream: streamOf(track),
});

const playable = (list) => list.filter((track) => track?.title && track.streamable !== false && track.policy !== "BLOCK").map(trackFrom).filter((track) => track.stream);

/** Results that arrive as bare ids (playlist contents) are filled in. */
async function fill(list) {
    const bare = list.filter((track) => !track.title).map((track) => track.id);
    if (!bare.length) return list;
    const full = new Map();
    for (let at = 0; at < bare.length; at += 30) {
        for (const track of await api("tracks", { ids: bare.slice(at, at + 30).join(",") })) full.set(track.id, track);
    }
    return list.map((track) => full.get(track.id) ?? track);
}

const artistFrom = (user) => ({ kind: "artist", source: "soundcloud", id: user.id, title: user.username, subtitle: user.followers_count ? `${new Intl.NumberFormat("en", { notation: "compact" }).format(user.followers_count)} followers` : "artist", art: bigger(user.avatar_url) });
const listFrom = (list) => ({ kind: "playlist", source: "soundcloud", id: list.id, title: list.title, subtitle: list.user?.username ?? "playlist", art: bigger(list.artwork_url ?? list.tracks?.find((track) => track.artwork_url)?.artwork_url ?? list.user?.avatar_url) });

export async function tracks({ query = "", genre = "" } = {}) {
    if (query) return playable((await api("search/tracks", { q: query, limit: "40" })).collection);
    if (genre === "lofi") return playable((await api("search/tracks", { q: "lofi", limit: "40" })).collection);
    const chart = await api("charts", { kind: "trending", genre: `soundcloud:genres:${genre || "all-music"}`, limit: "40" });
    return playable(chart.collection.map((entry) => entry.track));
}

export const searchArtists = async (query) => (await api("search/users", { q: query, limit: "12" })).collection.map(artistFrom);
export const searchPlaylists = async (query) => (await api("search/playlists_without_albums", { q: query, limit: "12" })).collection.filter((list) => list.track_count).map(listFrom);
export const trendingPlaylists = async () => (await api("search/playlists_without_albums", { q: "top hits", limit: "16" })).collection.filter((list) => list.track_count).map(listFrom);

export async function collection({ kind, id }) {
    if (kind === "artist") return playable((await api(`users/${encodeURIComponent(id)}/tracks`, { limit: "50" })).collection);
    const list = await api(`playlists/${encodeURIComponent(id)}`);
    return playable(await fill(list.tracks ?? []));
}

// ---------- playing ----------

const ask = async (transcoding) => {
    const { url } = await api(new URL(transcoding.url).pathname.slice(1), { track_authorization: transcoding.auth ?? "" });
    return url;
};

/** A saved song's stored details go stale; this asks SoundCloud for new ones. */
async function refreshed(track) {
    const fresh = streamOf(await api(`tracks/${track.id.slice(3)}`));
    if (!fresh) throw new Error("this song can't be streamed any more");
    return fresh;
}

function parsePlaylist(text, base) {
    const lines = text.split("\n").map((line) => line.trim());
    const init = lines.find((line) => line.startsWith("#EXT-X-MAP"))?.match(/URI="([^"]+)"/)?.[1];
    const parts = [];
    let length = 0;
    let total = 0;
    for (const line of lines) {
        if (line.startsWith("#EXTINF:")) length = parseFloat(line.slice(8)) || 0;
        else if (line && !line.startsWith("#")) {
            parts.push(new URL(line, base).href);
            total += length;
        }
    }
    return { init: init && new URL(init, base).href, parts, total };
}

/** Plays an HLS stream by appending its pieces to a media source, so nothing has to be downloaded first. */
function streamParts(playlist, mime, audio, proxied) {
    const source = new MediaSource();
    const url = URL.createObjectURL(source);
    let stopped = false;

    source.addEventListener("sourceopen", async () => {
        const buffer = source.addSourceBuffer(mime);
        const settle = () => new Promise((resolve, reject) => {
            buffer.addEventListener("updateend", resolve, { once: true });
            buffer.addEventListener("error", () => reject(new Error("the browser rejected the audio")), { once: true });
        });
        const append = async (data) => {
            for (;;) {
                try {
                    buffer.appendBuffer(data);
                    return await settle();
                } catch (error) {
                    if (error.name !== "QuotaExceededError" || stopped) throw error;
                    // a very long recording: let go of what was already played
                    buffer.remove(0, Math.max(0, audio.currentTime - 20));
                    await settle();
                    await new Promise((resolve) => setTimeout(resolve, 1500));
                }
            }
        };
        try {
            if (playlist.total) source.duration = playlist.total;
            const wanted = [playlist.init, ...playlist.parts].filter(Boolean);
            // a few pieces are always on their way; they're added strictly in order
            const inFlight = new Map();
            const fetchPiece = (at) => inFlight.get(at) ?? inFlight.set(at, getBuffer(wanted[at], { proxied })).get(at);
            for (let at = 0; at < wanted.length && !stopped; at += 1) {
                for (let next = at; next < Math.min(wanted.length, at + AHEAD); next += 1) fetchPiece(next).catch(() => {});
                const data = await fetchPiece(at);
                inFlight.delete(at);
                if (stopped) return;
                await append(data);
            }
            if (!stopped && source.readyState === "open") source.endOfStream();
        } catch (error) {
            console.warn(`streaming stopped: ${error.message}`);
            if (!stopped && source.readyState === "open") {
                try { source.endOfStream("network"); } catch { /* already closed */ }
            }
        }
    }, { once: true });

    return { url, release() { stopped = true; URL.revokeObjectURL(url); } };
}

/**
 * Something an audio element can play for this song: { url, release }.
 * `proxied` skips the direct attempt, for when the first try failed on this network.
 */
export async function audioFor(track, audio, { proxied = false } = {}) {
    let stream = track.stream;
    let link;
    try {
        if (!stream) throw new Error("no stream details");
        link = await ask(stream);
    } catch {
        stream = await refreshed(track);
        link = await ask(stream);
    }
    if (!stream.hls) {
        if (!proxied) return { url: link, release() {} };
        const blob = URL.createObjectURL(new Blob([await getBuffer(link, { proxied })], { type: stream.mime }));
        return { url: blob, release: () => URL.revokeObjectURL(blob) };
    }
    const playlist = parsePlaylist(await getText(link, { proxied }), link);
    if (!playlist.parts.length) throw new Error("the playlist is empty");
    return streamParts(playlist, stream.mime, audio, proxied);
}
