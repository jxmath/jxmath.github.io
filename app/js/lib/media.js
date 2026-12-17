import { getJson } from "./net.js";
import { read, write } from "./store.js";
import * as soundcloud from "./soundcloud.js";

// Anime from Kitsu + Anikoto. Music from SoundCloud / Audius. No keys.
const AUDIUS = "https://api.audius.co/v1";
const KITSU = "https://kitsu.io/api/edge";
const ANIKOTO = "https://anikotoapi.site";

const plain = (html) => (html ? new DOMParser().parseFromString(html, "text/html").body.textContent.trim() : "");

// ---------- anime: Kitsu + Anikoto ----------

// What the details window offers: the trailer, and where the show can be watched for free and legally
// (ad supported services and the official channels that put whole episodes on YouTube).
function watching(title, trailer = "") {
    const q = encodeURIComponent(title);
    return {
        embed: trailer ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer)}` : "",
        embedLabel: "trailer",
        links: [
            { label: "free on youtube", url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} full episode`)}` },
            { label: "free on tubi", url: `https://tubitv.com/search/${q}` },
            { label: "crunchyroll", url: `https://www.crunchyroll.com/search?q=${q}` },
        ],
    };
}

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
        ...watching(title, a.youtubeVideoId),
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
        ...watching(title),
    };
}

// Jikan (MyAnimeList) and AniList cover for Kitsu: whichever answers first is used, so one site being down or blocked doesn't empty the page
const JIKAN = "https://api.jikan.moe/v4";

function jikanCard(item) {
    const title = item.title_english || item.title || "untitled";
    return {
        key: `anime:mal:${item.mal_id}`,
        kind: "anime",
        title,
        year: item.year ? String(item.year) : (item.aired?.from ?? "").slice(0, 4),
        art: item.images?.jpg?.large_image_url || item.images?.jpg?.image_url || "",
        summary: plain(item.synopsis || ""),
        meta: [item.episodes && `${item.episodes} episodes`, item.type, item.score && `${Math.round(item.score * 10)}%`].filter(Boolean).join(" · "),
        ...watching(title, item.trailer?.youtube_id),
    };
}

const ANILIST_QUERY = `query ($search: String, $sort: [MediaSort]) {
  Page(perPage: 40) {
    media(type: ANIME, isAdult: false, search: $search, sort: $sort) {
      id seasonYear episodes averageScore format description(asHtml: false)
      title { english romaji } coverImage { large }
      trailer { id site }
    }
  }
}`;

function anilistCard(item) {
    const title = item.title.english || item.title.romaji || "untitled";
    return {
        key: `anime:anilist:${item.id}`,
        kind: "anime",
        title,
        year: item.seasonYear ? String(item.seasonYear) : "",
        art: item.coverImage?.large ?? "",
        summary: plain(item.description || ""),
        meta: [item.episodes && `${item.episodes} episodes`, item.format, item.averageScore && `${item.averageScore}%`].filter(Boolean).join(" · "),
        ...watching(title, item.trailer?.site === "youtube" ? item.trailer.id : ""),
    };
}

async function anilist(query) {
    const variables = query ? { search: query, sort: ["SEARCH_MATCH"] } : { sort: ["TRENDING_DESC"] };
    const response = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: ANILIST_QUERY, variables }),
        signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error(`anilist responded ${response.status}`);
    return (await response.json()).data.Page.media.map(anilistCard);
}

const KITSU_FIELDS = "fields[anime]=youtubeVideoId,canonicalTitle,titles,synopsis,description,posterImage,startDate,episodeCount,averageRating,subtype";

/** Finds anime. Every source is asked at once and the first one with results wins. */
export async function anime(query = "") {
    const q = encodeURIComponent(query);
    const sources = [
        async () => (await getJson(query ? `${KITSU}/anime?filter[text]=${q}&page[limit]=40&${KITSU_FIELDS}` : `${KITSU}/anime?sort=-user_count&page[limit]=30&${KITSU_FIELDS}`)).data.map(kitsuCard),
        async () => (await getJson(query ? `${JIKAN}/anime?q=${q}&limit=25&sfw=true` : `${JIKAN}/top/anime?filter=bypopularity&limit=25&sfw=true`)).data.map(jikanCard),
        () => anilist(query),
    ];
    const key = query ? "animeCache:search" : "animeCache:front"; // the front page and the last search are kept for when nothing answers
    let items;
    try {
        // a source that hasn't answered in 12 seconds is given up on, so the page never loads forever
        const limited = (source) => Promise.race([source(), new Promise((_, reject) => setTimeout(() => reject(new Error("took too long")), 12_000))]);
        items = await Promise.any(sources.map(async (source) => {
            const found = await limited(source);
            if (!found.length && !query) throw new Error("no results");
            return found;
        }));
    } catch (error) {
        // every source failed: show what this search found last time, if anything
        const old = read(key, null);
        if (old?.items?.length && (!query || old.query === query)) return old.items;
        throw new Error(`no anime source answered (${[...(error.errors ?? [])].map((reason) => reason.message).join("; ")})`);
    }
    const seen = new Set();
    items = items.filter((item) => item.title && !seen.has(item.title.toLowerCase()) && seen.add(item.title.toLowerCase()));
    if (!query) {
        // newly added shows from Anikoto go on the end of the front page when it answers in time
        const fresh = await Promise.race([getJson(`${ANIKOTO}/recent-anime?page=1&per_page=40`).catch(() => null), new Promise((resolve) => setTimeout(resolve, 3000, null))]);
        if (fresh?.ok && Array.isArray(fresh.data)) {
            for (const item of fresh.data.map(anikotoCard)) {
                const name = item.title.toLowerCase();
                if (!seen.has(name) && item.art) { seen.add(name); items.push(item); }
            }
        }
    }
    items = items.slice(0, 60);
    write(key, { time: Date.now(), query, items: items.map((item) => ({ ...item, summary: item.summary.slice(0, 400) })) });
    return items;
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
