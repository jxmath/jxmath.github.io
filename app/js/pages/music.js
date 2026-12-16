// The music page. Audio itself lives in the shell (js/shell/player.js), so songs keep going while you browse.
import { bootPage, shell } from "./boot.js";
import { collection, lyrics, searchArtists, searchPlaylists, tracks, trendingPlaylists } from "../lib/media.js";
import { proxiedImage } from "../lib/net.js";
import { read, write } from "../lib/store.js";
import { settings } from "../lib/settings.js";
import { formDialog, openModal, toast } from "../lib/ui.js";
import { icon } from "../lib/icons.js";

bootPage({ stars: false });

const VIEWS = ["discover", "liked", "playlists", "recent", "my files"];
const GENRES = [["", "trending"], ["hiphoprap", "hip-hop"], ["pop", "pop"], ["rbsoul", "r&b"], ["electronic", "electronic"], ["lofi", "lo-fi"], ["rock", "rock"], ["country", "country"]];
const player = shell.player;
const $ = (id) => document.getElementById(id);
const body = $("body"), search = $("search");

const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
};
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const button = (text, run, kind = "") => {
    const node = el("button", { className: `btn ${kind}`.trim(), type: "button", textContent: text });
    node.addEventListener("click", run);
    return node;
};
const round = (glyph, label, run) => {
    const node = el("button", { className: "round", type: "button", ariaLabel: label, title: label, innerHTML: icon(glyph) });
    node.addEventListener("click", run);
    return node;
};
const list = (key) => read(key, []);

/** Artwork with a note behind it, so a missing or blocked image never shows a broken picture. */
function paintArt(node, art) {
    if (node.dataset.art === art) return;
    node.dataset.art = art;
    node.innerHTML = icon("m-note");
    if (!art) return;
    const image = el("img", { src: art, alt: "", loading: "lazy" });
    proxiedImage(image, () => image.remove());
    node.append(image);
}
const artwork = (art) => {
    const node = el("span", { className: "art" });
    paintArt(node, art);
    return node;
};

let view = "discover";
let genre = "";
let opened = null; // the artist or playlist being looked at
let token = 0;

// ---------- library ----------

const isLiked = (track) => list("musicLikes").some((other) => other.id === track?.id);
function toggleLike(track) {
    if (!track) return;
    if (track.src) return toast("songs from your device can't be saved");
    const others = list("musicLikes").filter((other) => other.id !== track.id);
    write("musicLikes", isLiked(track) ? others : [track, ...others]);
    if (view === "liked" && !opened) render();
    else paintMarks();
}

function addToPlaylist(track, id) {
    const playlists = list("musicPlaylists");
    const target = playlists.find((playlist) => playlist.id === id);
    if (!target) return;
    if (!target.tracks.some((other) => other.id === track.id)) target.tracks.push(track);
    write("musicPlaylists", playlists);
    toast(`added to ${target.title}`);
}

function newPlaylist(track) {
    formDialog({
        title: "new playlist",
        fields: [{ name: "title", label: "name" }],
        save: "create",
        onSave: ({ title }) => {
            if (!title) return "give it a name";
            const id = `mine:${Date.now()}`;
            write("musicPlaylists", [...list("musicPlaylists"), { id, title, tracks: [] }]);
            if (track) addToPlaylist(track, id);
            if (view === "playlists") render();
        },
    });
}

// ---------- dialogs ----------

function dialog(title, ...content) {
    const box = el("div", { className: "modal sheet" });
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    const actions = el("div", { className: "modal-actions" });
    box.append(el("h2", { textContent: title }), ...content, actions);
    const close = openModal(box);
    actions.append(button("close", () => { close(); box.dispatchEvent(new Event("closed")); }));
    return { box, close };
}

function addMenu(track, playlistId) {
    const options = el("div", { className: "options" });
    const { close } = dialog(track.title, options);
    const option = (text, run) => options.append(button(text, () => { close(); run(); }));
    option("play next", () => player.add(track, { next: true }));
    option("add to queue", () => player.add(track));
    if (!track.src) {
        for (const playlist of list("musicPlaylists")) option(`add to ${playlist.title}`, () => addToPlaylist(track, playlist.id));
        option("add to a new playlist", () => newPlaylist(track));
        if (track.artistId) option(`more by ${track.artist}`, () => open({ kind: "artist", id: track.artistId, title: track.artist, subtitle: "artist", art: "" }));
    }
    if (playlistId) option("remove from this playlist", () => {
        const playlists = list("musicPlaylists");
        const target = playlists.find((playlist) => playlist.id === playlistId);
        target.tracks = target.tracks.filter((other) => other.id !== track.id);
        write("musicPlaylists", playlists);
        render();
    });
}

function showQueue() {
    const holder = el("div", { className: "queue" });
    const draw = () => {
        const { queue, index } = player.state();
        const rows = songRows([...queue], { onPick: (at) => { player.playAt(at); draw(); } });
        holder.replaceChildren(rows);
        [...rows.children].forEach((row, at) => row.classList.toggle("done", at < index));
        paintMarks();
    };
    dialog("up next", holder);
    draw();
}

// ---------- rows and tiles ----------

function songRows(songs, { playlistId, onPick } = {}) {
    return el("ol", { className: "songs" }, ...songs.map((track, index) => {
        const pick = el("button", { className: "pick", type: "button" }, artwork(track.art),
            el("span", { className: "names" }, el("strong", { textContent: track.title }), el("span", { textContent: track.artist })));
        pick.addEventListener("click", () => (onPick ? onPick(index) : player.play(songs, index)));
        const like = round("heart", `like ${track.title}`, () => toggleLike(track));
        like.classList.add("row-like");
        like.hidden = Boolean(track.src);
        const item = el("li", { className: "song" }, pick, el("span", { className: "length", textContent: track.duration ? clock(track.duration) : "" }),
            like, round("plus", `add ${track.title}`, () => addMenu(track, playlistId)));
        item.dataset.id = track.id;
        return item;
    }));
}

function tiles(entries) {
    return el("div", { className: "tiles" }, ...entries.map((entry) => {
        const tile = el("button", { className: `tile ${entry.kind}`, type: "button" }, artwork(entry.art), el("strong", { textContent: entry.title }), el("span", { textContent: entry.subtitle }));
        tile.addEventListener("click", () => open(entry));
        return tile;
    }));
}

const playRow = (songs, ...extra) => el("div", { className: "play-row" },
    songs.length && button("play", () => player.play(songs), "primary"),
    songs.length && button("shuffle", () => player.play(songs, 0, { random: true })),
    ...extra);

const empty = (text, ...actions) => el("div", { className: "empty" }, el("p", { textContent: text }), ...actions);
const heading = (text) => el("h2", { textContent: text });

/** A block that loads on its own: a note while it works, then content, or an error with retry. */
function later(load, draw) {
    const holder = el("div");
    const run = async () => {
        holder.replaceChildren(empty("loading..."));
        try {
            const data = await load();
            holder.replaceChildren(...[draw(data)].flat().filter(Boolean));
            paintMarks();
        } catch (error) {
            console.warn(`music: ${error.message}`);
            holder.replaceChildren(empty("couldn't reach the music service. it may be down or blocked here.", button("retry", run)));
        }
    };
    run();
    return holder;
}

// ---------- views ----------

function discover() {
    const query = search.value.trim();
    if (query) {
        return [
            later(() => tracks({ query }), (songs) => (songs.length ? [heading("songs"), songRows(songs)] : empty("no songs match that"))),
            later(() => searchArtists(query), (found) => found.length && [heading("artists"), tiles(found)]),
            later(() => searchPlaylists(query), (found) => found.length && [heading("playlists"), tiles(found)]),
        ];
    }
    const genres = el("div", { className: "pills small" }, ...GENRES.map(([value, label]) => {
        const node = el("button", { type: "button", textContent: label });
        node.setAttribute("aria-pressed", value === genre);
        node.addEventListener("click", () => { genre = value; render(); });
        return node;
    }));
    return [
        genres,
        !genre && later(trendingPlaylists, (entries) => entries.length && [heading("playlists"), tiles(entries.slice(0, 12))]),
        later(() => tracks(genre ? { genre } : {}), (songs) => (songs.length ? [heading("trending songs"), playRow(songs), songRows(songs)] : empty("nothing here right now"))),
    ];
}

function detail(entry) {
    const mine = String(entry.id).startsWith("mine:");
    const saved = () => list("musicSaved").some((other) => other.id === entry.id);
    const back = button("back", () => { opened = null; render(); });
    const keep = button(saved() ? "saved" : "save", () => {
        const others = list("musicSaved").filter((other) => other.id !== entry.id);
        write("musicSaved", saved() ? others : [entry, ...others]);
        keep.textContent = saved() ? "saved" : "save";
    });
    const remove = button("delete playlist", () => {
        write("musicPlaylists", list("musicPlaylists").filter((other) => other.id !== entry.id));
        opened = null;
        render();
    }, "danger");
    const draw = (songs) => [
        playRow(songs, mine ? remove : keep),
        songs.length ? songRows(songs, { playlistId: mine ? entry.id : undefined }) : empty("nothing in here yet. use the plus on a song to add it."),
    ];
    return [
        el("div", { className: "detail-head" }, back, heading(entry.title)),
        ...(mine ? draw(list("musicPlaylists").find((other) => other.id === entry.id)?.tracks ?? []) : [later(() => collection(entry), draw)]),
    ];
}

const views = {
    discover,
    liked() {
        const songs = list("musicLikes");
        return songs.length ? [playRow(songs), songRows(songs)] : [empty("tap the heart on any song and it lands here.")];
    },
    playlists() {
        const mine = list("musicPlaylists").map((entry) => ({ kind: "playlist", id: entry.id, title: entry.title, subtitle: `${entry.tracks.length} ${entry.tracks.length === 1 ? "song" : "songs"}`, art: entry.tracks[0]?.art ?? "" }));
        const saved = list("musicSaved");
        return [
            el("div", { className: "play-row" }, button("new playlist", () => newPlaylist(), "primary")),
            mine.length ? tiles(mine) : empty("no playlists yet"),
            saved.length && heading("saved"),
            saved.length && tiles(saved),
        ];
    },
    recent() {
        const songs = list("musicRecent");
        if (!songs.length) return [empty(settings.get("saveHistory") ? "songs you play show up here." : "history is off in settings, so nothing gets written down.")];
        return [playRow(songs, button("clear", () => { write("musicRecent", []); render(); })), songRows(songs)];
    },
    "my files"() {
        const songs = [...player.localFiles()];
        const add = button("add files", () => $("files").click(), "primary");
        return songs.length ? [playRow(songs, add), songRows(songs)] : [empty("play songs from this device. they stay on it and are forgotten when the browser closes.", add)];
    },
};

function render() {
    token += 1;
    body.replaceChildren(...(opened ? detail(opened) : views[view]()).filter(Boolean));
    for (const tab of $("views").children) tab.setAttribute("aria-selected", !opened && tab.textContent === view);
    paintMarks();
}

function open(entry) {
    opened = entry;
    render();
    scrollTo(0, 0);
}

/** Marks the song that's playing and the hearts of liked ones. */
function paintMarks() {
    const { track } = player.state();
    const liked = new Set(list("musicLikes").map((other) => String(other.id)));
    for (const row of document.querySelectorAll(".song")) {
        row.classList.toggle("current", row.dataset.id === String(track?.id));
        row.querySelector(".row-like").classList.toggle("on", liked.has(row.dataset.id));
    }
    $("like").classList.toggle("on", isLiked(track));
}

for (const name of VIEWS) {
    const tab = el("button", { type: "button", role: "tab", textContent: name });
    tab.addEventListener("click", () => { view = name; opened = null; search.value = ""; render(); });
    $("views").append(tab);
}

let typing = 0;
search.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => { view = "discover"; opened = null; render(); }, 450);
});
$("files").addEventListener("change", (event) => {
    player.addFiles([...event.target.files]);
    event.target.value = "";
    render();
});

// ---------- lyrics: a preview on the page, all of them in a dialog ----------

const found = new Map(); // track id -> result, so replaying a song doesn't ask again
let wordsFor = null;
let words = null;
let status = "";
let sheet = null; // the open lyrics dialog

const lineAt = (time) => {
    let now = -1;
    while (now + 1 < words.lines.length && words.lines[now + 1].time <= time + 0.2) now += 1;
    return now;
};

async function loadLyrics(track) {
    wordsFor = track.id;
    words = null;
    paintLyrics();
    if (track.src) status = "no lyrics for songs from your device.";
    else {
        status = "looking for lyrics...";
        paintLyrics();
        try {
            if (!found.has(track.id)) found.set(track.id, await lyrics(track));
            if (wordsFor !== track.id) return;
            const result = found.get(track.id);
            words = result?.lines ? result : null;
            status = words ? "" : result?.instrumental ? "this one's an instrumental." : "no lyrics for this one.";
        } catch (error) {
            console.warn(`lyrics: ${error.message}`);
            if (wordsFor !== track.id) return;
            status = "couldn't reach the lyrics site.";
        }
    }
    paintLyrics();
}

let shownLine = -2;
let previewItems = [];
let previewFor = null;
function paintPreview(time) {
    $("preview").hidden = !words;
    if (!words) { previewFor = null; return; }
    const list = $("preview-lines");
    const fresh = previewFor !== words;
    if (fresh) {
        // one list for the whole song; moving it up is what scrolls, so it can glide
        previewFor = words;
        previewItems = words.lines.map((line) => el("li", { textContent: line.text || "♪" }));
        list.replaceChildren(...previewItems);
        list.classList.add("still");
        shownLine = -2;
    }
    const now = words.synced ? lineAt(time) : -1;
    if (now === shownLine) return;
    shownLine = now;
    const anchor = previewItems[Math.max(now, 0)];
    previewItems.forEach((item, index) => { item.dataset.d = words.synced ? Math.max(-2, Math.min(3, index - now)) : (index < 4 ? 1 : 3); });
    list.style.transform = `translateY(${-anchor.offsetTop + 8}px)`;
    if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => list.classList.remove("still")));
}

function paintSheet(time, force = false) {
    if (!sheet?.box.isConnected || !words?.synced) return;
    const now = lineAt(time);
    if (now === sheet.lit && !force) return;
    sheet.lit = now;
    const items = sheet.holder.querySelectorAll("li");
    items.forEach((item, index) => item.classList.toggle("now-line", index === now));
    const item = items[Math.max(now, 0)];
    if (item) sheet.holder.scrollTo({ top: item.offsetTop - sheet.holder.clientHeight * 0.35, behavior: "smooth" });
}

function fillSheet() {
    if (!sheet?.box.isConnected) return;
    sheet.lit = -2;
    const retry = status.startsWith("couldn't") && button("retry", () => loadLyrics(player.state().track));
    sheet.holder.replaceChildren(...(words ? [el("ol", { className: words.synced ? "" : "plain" }, ...words.lines.map((line) => {
        if (!words.synced) return el("li", { textContent: line.text });
        const jump = el("button", { type: "button", textContent: line.text || "♪" });
        jump.addEventListener("click", () => player.seek(line.time));
        return el("li", {}, jump);
    }))] : [empty(status, retry)]));
    paintSheet(player.state().time, true);
}

function paintLyrics() {
    shownLine = -2;
    paintPreview(player.state().time);
    fillSheet();
}

function showLyrics() {
    const { track } = player.state();
    if (!track) return;
    const holder = el("div", { className: "words" });
    sheet = { ...dialog(track.title, holder), holder, lit: -2 };
    fillSheet();
}
$("preview-open").addEventListener("click", showLyrics);
$("lyrics-open").addEventListener("click", showLyrics);
$("queue-open").addEventListener("click", showQueue);

// ---------- the player bar ----------

const controls = {
    shuffle: round("shuffle", "shuffle", () => player.setShuffle(!player.state().shuffle)),
    previous: round("skip-prev", "previous", () => player.previous()),
    toggle: round("play", "play or pause", () => player.toggle()),
    next: round("skip-next", "next", () => player.next()),
    repeat: round("repeat", "repeat", () => player.cycleRepeat()),
};
controls.toggle.classList.add("big");
$("controls").append(...Object.values(controls));

let seeking = false;
$("seek").addEventListener("input", () => { seeking = true; });
$("seek").addEventListener("change", (event) => {
    seeking = false;
    player.seek((event.target.value / 1000) * player.state().duration);
});

$("volume").value = player.state().volume;
$("volume").addEventListener("input", (event) => player.volume(Number(event.target.value)));
let loudness = player.state().volume || 0.8;
$("mute").addEventListener("click", () => {
    const { volume } = player.state();
    if (volume) loudness = volume;
    player.volume(volume ? 0 : loudness);
    $("volume").value = volume ? 0 : loudness;
});
$("like").addEventListener("click", () => toggleLike(player.state().track));

let shownTrack = null;
let shownState = "";

function update({ track, playing, time, duration, shuffle, repeat, version, volume }) {
    $("playbar").hidden = !track;
    document.body.classList.toggle("has-player", Boolean(track));
    if (!track) return;
    $("elapsed").textContent = clock(time);
    $("length").textContent = clock(duration);
    if (!seeking) $("seek").value = duration ? Math.round((time / duration) * 1000) : 0;

    // only rebuild icons when they change, so clicks never land on a node being replaced
    const stamp = `${playing}|${shuffle}|${repeat}|${Boolean(volume)}`;
    if (stamp !== shownState) {
        shownState = stamp;
        controls.toggle.innerHTML = icon(playing ? "pause" : "play");
        controls.shuffle.classList.toggle("on", shuffle);
        controls.repeat.classList.toggle("on", repeat > 0);
        controls.repeat.innerHTML = icon(repeat === 2 ? "repeat-one" : "repeat");
        controls.repeat.ariaLabel = ["repeat is off", "repeating all", "repeating this song"][repeat];
        $("mute").innerHTML = icon(volume ? "volume" : "volume-off");
    }
    if (shownTrack !== `${track.id}|${version}`) {
        shownTrack = `${track.id}|${version}`;
        $("now-title").textContent = track.title;
        $("now-artist").textContent = track.artist;
        paintArt($("now-art"), track.art);
        paintMarks();
    }
    if (wordsFor !== track.id) loadLyrics(track);
    else {
        paintPreview(time);
        paintSheet(time);
    }
}
const stop = player.subscribe(update);
window.addEventListener("pagehide", stop);

document.addEventListener("keydown", (event) => {
    if (event.target.closest("input, textarea, button")) return;
    if (event.ctrlKey && event.key === "ArrowRight") return player.next();
    if (event.ctrlKey && event.key === "ArrowLeft") return player.previous();
    if (event.key === " ") { event.preventDefault(); player.toggle(); }
});

render();
