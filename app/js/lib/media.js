// Where watch and music get their data. All free public APIs that need no key:
// Internet Archive (old films and cartoons), TVmaze (shows), AniList (anime) and Audius (music).
const TIMEOUT_MS = 10_000;
const ARCHIVE = "https://archive.org";
const AUDIUS = "https://api.audius.co/v1";

/** Direct first; if the network blocks it, go through the proxy (GET only). */
async function getJson(url) {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (response.ok) return await response.json();
        throw new Error(`responded ${response.status}`);
    } catch (error) {
        const { proxy } = await import("./proxy.js");
        try { return JSON.parse(await proxy.fetchText(url)); } catch { throw error; }
    }
}

const plain = (html) => (html ? new DOMParser().parseFromString(html, "text/html").body.textContent.trim() : "");

// ---------- movies: Internet Archive ----------

const COLLECTIONS = "collection:(Film_Noir OR SciFi_Horror OR Comedy_Films OR silent_films OR classic_cartoons)";
const SKIP = "-title:(sex OR nude) -subject:(adult OR erotic OR nudity)";

export async function movies(query = "", page = 1) {
    const words = query.replace(/[^\p{L}\p{N} ]+/gu, " ").trim();
    const q = `${COLLECTIONS} AND mediatype:movies AND ${SKIP}${words ? ` AND title:(${words})` : ""}`;
    const params = new URLSearchParams({ q, rows: "40", page: String(page), output: "json" });
    for (const field of ["identifier", "title", "year", "description"]) params.append("fl[]", field);
    params.append("sort[]", "downloads desc");
    const { response } = await getJson(`${ARCHIVE}/advancedsearch.php?${params}`);
    return response.docs.map((doc) => ({
        key: `movie:${doc.identifier}`,
        kind: "movie",
        title: String(doc.title ?? doc.identifier),
        year: doc.year ?? "",
        art: `${ARCHIVE}/services/img/${doc.identifier}`,
        summary: plain(Array.isArray(doc.description) ? doc.description.join(" ") : doc.description),
        embed: `${ARCHIVE}/embed/${encodeURIComponent(doc.identifier)}`,
        links: [{ label: "open on internet archive", url: `${ARCHIVE}/details/${encodeURIComponent(doc.identifier)}` }],
    }));
}

// ---------- shows: TVmaze ----------

const showFrom = (show) => ({
    key: `show:${show.id}`,
    kind: "show",
    title: show.name,
    year: show.premiered?.slice(0, 4) ?? "",
    art: show.image?.medium ?? "",
    summary: plain(show.summary),
    meta: [show.network?.name ?? show.webChannel?.name, show.genres?.join(", "), show.rating?.average && `${show.rating.average}/10`].filter(Boolean).join(" · "),
    links: [
        show.officialSite && { label: "official site", url: show.officialSite },
        { label: "where to watch", url: `https://www.justwatch.com/us/search?q=${encodeURIComponent(show.name)}` },
    ].filter(Boolean),
});

export async function shows(query = "") {
    if (query) return (await getJson(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`)).map((hit) => showFrom(hit.show));
    const all = await getJson("https://api.tvmaze.com/shows?page=0");
    return all.sort((a, b) => b.weight - a.weight || (b.rating?.average ?? 0) - (a.rating?.average ?? 0)).slice(0, 60).map(showFrom);
}

// ---------- anime: AniList ----------

const ANIME_QUERY = `query ($search: String, $sort: [MediaSort]) {
  Page(perPage: 50) {
    media(type: ANIME, isAdult: false, search: $search, sort: $sort) {
      id seasonYear episodes averageScore genres description(asHtml: false)
      title { english romaji } coverImage { large }
      trailer { id site }
      externalLinks { site url type }
    }
  }
}`;

export async function anime(query = "") {
    const variables = query ? { search: query, sort: ["SEARCH_MATCH"] } : { sort: ["TRENDING_DESC"] };
    const response = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: ANIME_QUERY, variables }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`anilist responded ${response.status}`);
    const { data } = await response.json();
    return data.Page.media.map((item) => {
        const title = item.title.english ?? item.title.romaji;
        const streams = item.externalLinks.filter((link) => link.type === "STREAMING").map((link) => ({ label: `watch on ${link.site.toLowerCase()}`, url: link.url }));
        return {
            key: `anime:${item.id}`,
            kind: "anime",
            title,
            year: item.seasonYear ?? "",
            art: item.coverImage.large,
            summary: plain(item.description),
            meta: [item.episodes && `${item.episodes} episodes`, item.genres.join(", "), item.averageScore && `${item.averageScore}%`].filter(Boolean).join(" · "),
            embed: item.trailer?.site === "youtube" ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(item.trailer.id)}` : "",
            embedLabel: "trailer",
            links: streams.length ? streams : [{ label: "where to watch", url: `https://www.justwatch.com/us/search?q=${encodeURIComponent(title)}` }],
        };
    });
}

// ---------- music: Audius ----------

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

export async function tracks({ query = "", genre = "" } = {}) {
    if (query) return playable(await audius("tracks/search", { query, limit: "30" }));
    return playable(await audius("tracks/trending", genre ? { genre, limit: "50" } : { limit: "50" }));
}

export const searchArtists = async (query) => (await audius("users/search", { query, limit: "12" })).map(artistFrom);
export const searchPlaylists = async (query) => (await audius("playlists/search", { query, limit: "12" })).map(listFrom);
export const trendingPlaylists = async () => (await audius("playlists/trending", { limit: "16" })).map(listFrom);

/** The songs behind an artist or playlist card. */
export async function collection({ kind, id }) {
    const path = kind === "artist" ? `users/${encodeURIComponent(id)}/tracks` : `playlists/${encodeURIComponent(id)}/tracks`;
    return playable(await audius(path, { limit: "100" }));
}

// ---------- lyrics: LRCLIB ----------

// uploads often add "(prod. x)" or "[official audio]", which no lyrics database has
const bareTitle = (title) => title.replace(/[([{][^)\]}]*[)\]}]/g, " ").replace(/\s+(official|lyric)\s+(audio|video).*$/i, "").replace(/\s+/g, " ").trim() || title;

const timedLines = (lrc) => lrc.split("\n").flatMap((row) => {
    const match = row.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    return match ? [{ time: Number(match[1]) * 60 + Number(match[2]), text: match[3].trim() }] : [];
});

/** Resolves to { synced, lines }, { instrumental: true }, or null when nothing matches this recording. */
export async function lyrics({ title, artist, duration }) {
    const params = new URLSearchParams({ track_name: bareTitle(title), artist_name: artist });
    const found = await getJson(`https://lrclib.net/api/search?${params}`);
    // a different length means a different edit, and its timings (or words) would be wrong
    const close = found.filter((entry) => Math.abs(entry.duration - duration) <= 4);
    const best = close.find((entry) => entry.syncedLyrics) ?? close.find((entry) => entry.plainLyrics) ?? close.find((entry) => entry.instrumental);
    if (!best) return null;
    if (best.syncedLyrics) return { synced: true, lines: timedLines(best.syncedLyrics) };
    if (best.plainLyrics) return { synced: false, lines: best.plainLyrics.split("\n").map((text) => ({ text })) };
    return { instrumental: true };
}
