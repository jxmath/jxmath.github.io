import { getJson } from "./net.js";
import * as soundcloud from "./soundcloud.js";

// Anime from Kitsu + Anikoto. Music from SoundCloud / Audius. No keys.
const AUDIUS = "https://api.audius.co/v1";
const KITSU = "https://kitsu.io/api/edge";
const ANIKOTO = "https://anikotoapi.site";

const plain = (html) => (html ? new DOMParser().parseFromString(html, "text/html").body.textContent.trim() : "");

// ---------- anime: Kitsu + Anikoto ----------

function kitsuCard(resource) {
    const a = resource.attributes || {};
    const titles = a.titles || {};
    const title = titles.en || titles.en_us || a.canonicalTitle || titles.en_jp || titles.ja_jp || "untitled";
    const poster = a.posterImage?.large || a.posterImage?.medium || a.posterImage?.original || "";
    const year = (a.startDate || "").slice(0, 4);
    const score = a.averageRating ? Math.round(Number(a.averageRating)) : null;
    const eps = a.episodeCount;
    return {
        key: `anime:kitsu:${resource.id}`,
        kind: "anime",
        title,
        year,
        art: poster,
        summary: plain(a.synopsis || a.description || ""),
        meta: [eps && `${eps} episodes`, a.subtype, score && `${score}%`].filter(Boolean).join(" · "),
        links: [
            { label: "on kitsu", url: `https://kitsu.io/anime/${resource.id}` },
            { label: "where to watch", url: `https://www.justwatch.com/us/search?q=${encodeURIComponent(title)}` },
        ],
    };
}

function anikotoCard(record) {
    const title = (record.title || "").trim() || (record.titles || "").split(/[;\n]/)[0]?.trim() || "untitled";
    const poster = record.poster || record.background_image || "";
    const year = record.year ? String(record.year) : "";
    const score = record.score != null && record.score !== "" ? Number(record.score) : null;
    const eps = record.episodes != null ? Number(record.episodes) : null;
    return {
        key: `anime:anikoto:${record.id}`,
        kind: "anime",
        title,
        year,
        art: poster,
        summary: "",
        meta: [eps && Number.isFinite(eps) && eps > 0 && `${eps} episodes`, score != null && Number.isFinite(score) && `${score}`].filter(Boolean).join(" · "),
        links: [
            { label: "where to watch", url: `https://www.justwatch.com/us/search?q=${encodeURIComponent(title)}` },
        ],
    };
}

export async function anime(query = "") {
    if (query) {
        const q = encodeURIComponent(query);
        const data = await getJson(`${KITSU}/anime?filter[text]=${q}&page[limit]=40&fields[anime]=canonicalTitle,titles,synopsis,description,posterImage,startDate,episodeCount,averageRating,subtype`);
        return (data.data || []).map(kitsuCard);
    }
    const [kitsuData, anikotoData] = await Promise.all([
        getJson(`${KITSU}/anime?sort=-user_count&page[limit]=30&fields[anime]=canonicalTitle,titles,synopsis,description,posterImage,startDate,episodeCount,averageRating,subtype`),
        getJson(`${ANIKOTO}/recent-anime?page=1&per_page=40`).catch(() => null),
    ]);
    const seen = new Set();
    const out = [];
    for (const item of (kitsuData.data || []).map(kitsuCard)) {
        const k = item.title.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(item);
    }
    if (anikotoData?.ok && Array.isArray(anikotoData.data)) {
        for (const item of anikotoData.data.map(anikotoCard)) {
            const k = item.title.toLowerCase();
            if (seen.has(k) || !item.art) continue;
            seen.add(k);
            out.push(item);
        }
    }
    return out.slice(0, 60);
}

// ---------- music: Audius / SoundCloud ----------

const trackFrom = (track) => ({
    id: track.id,
    title: track.title,
    artist: track.user?.name ?? "unknown",
    artistId: track.user?.id ?? "",
    art: track.artwork?.["480x480"] ?? track.artwork?.["150x150"] ?? "",
    duration: track.duration,
});

const artistFrom = (user) => ({ kind: "artist", id: user.id, title: user.name, subtitle: "artist", art: user.profile_picture?.["480x480"] ?? user.profile_picture?.["150x150"] ?? "" });

const listFrom = (list) => ({
    kind: "playlist",
    id: list.id,
    title: list.playlist_name,
    subtitle: list.user?.name ?? "playlist",
    art: list.artwork?.["480x480"] ?? list.artwork?.["150x150"] ?? "",
});

export const streamUrl = (id) => `${AUDIUS}/tracks/${encodeURIComponent(id)}/stream?app_name=jxmath`;

async function audius(path, params = {}) {
    const { data } = await getJson(`${AUDIUS}/${path}?${new URLSearchParams({ app_name: "jxmath", ...params })}`);
    return data ?? [];
}

const playable = (list) => list.filter((track) => track.is_streamable !== false && !track.is_delete).map(trackFrom);

const AUDIUS_GENRES = { hiphoprap: "Hip-Hop/Rap", pop: "Pop", rbsoul: "R&B/Soul", electronic: "Electronic", lofi: "Lo-Fi", rock: "Rock", country: "Country" };

let soundcloudDownUntil = 0;

async function either(main, backup) {
    if (Date.now() >= soundcloudDownUntil) {
        try {
            return await Promise.race([main(), new Promise((_, reject) => setTimeout(() => reject(new Error("took too long")), 15_000))]);
        } catch (error) {
            console.warn(`soundcloud: ${error.message}; using audius for a while`);
            soundcloudDownUntil = Date.now() + 2 * 60_000;
        }
    }
    return backup();
}

export const tracks = ({ query = "", genre = "" } = {}) => either(
    () => soundcloud.tracks({ query, genre }),
    async () => {
        if (query) return playable(await audius("tracks/search", { query, limit: "30" }));
        const params = AUDIUS_GENRES[genre] ? { genre: AUDIUS_GENRES[genre], limit: "50" } : { limit: "50" };
        return playable(await audius("tracks/trending", params));
    },
);

export const searchArtists = (query) => either(() => soundcloud.searchArtists(query), async () => (await audius("users/search", { query, limit: "12" })).map(artistFrom));
export const searchPlaylists = (query) => either(() => soundcloud.searchPlaylists(query), async () => (await audius("playlists/search", { query, limit: "12" })).map(listFrom));
export const trendingPlaylists = () => either(() => soundcloud.trendingPlaylists(), async () => (await audius("playlists/trending", { limit: "16" })).map(listFrom));

export async function collection(entry) {
    if (entry.source === "soundcloud") return soundcloud.collection(entry);
    const path = entry.kind === "artist" ? `users/${encodeURIComponent(entry.id)}/tracks` : `playlists/${encodeURIComponent(entry.id)}/tracks`;
    return playable(await audius(path, { limit: "100" }));
}

// ---------- lyrics: LRCLIB ----------

const bareTitle = (title) => title.replace(/[([{][^)\]}]*[)\]}]/g, " ").replace(/\s+(official|lyric)\s+(audio|video).*$/i, "").replace(/\s+/g, " ").trim() || title;

const timedLines = (lrc) => lrc.split("\n").flatMap((row) => {
    const match = row.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    return match ? [{ time: Number(match[1]) * 60 + Number(match[2]), text: match[3].trim() }] : [];
});

export async function lyrics({ title, artist, duration }) {
    const named = title.match(/^(.{2,60}?)\s+-\s+(.+)$/);
    if (named) [, artist, title] = named;
    const params = new URLSearchParams({ track_name: bareTitle(title), artist_name: artist });
    const found = await getJson(`https://lrclib.net/api/search?${params}`);
    const close = found.filter((entry) => Math.abs(entry.duration - duration) <= 4);
    const best = close.find((entry) => entry.syncedLyrics) ?? close.find((entry) => entry.plainLyrics) ?? close.find((entry) => entry.instrumental);
    if (!best) return null;
    if (best.syncedLyrics) return { synced: true, lines: timedLines(best.syncedLyrics) };
    if (best.plainLyrics) return { synced: false, lines: best.plainLyrics.split("\n").map((text) => ({ text })) };
    return { instrumental: true };
}
