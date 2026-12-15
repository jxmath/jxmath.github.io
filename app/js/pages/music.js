// The music page. Layout follows korimako: a side rail, a rounded content panel, a floating player and a
// full now-playing view with the queue and lyrics. Audio itself lives in the shell (js/shell/player.js).
import { bootPage, go, shell } from "./boot.js";
import { collection, lyrics, searchArtists, searchPlaylists, tracks, trendingPlaylists } from "../lib/media.js";
import { read, write } from "../lib/store.js";
import { settings } from "../lib/settings.js";
import { formDialog, toast } from "../lib/ui.js";
import { icon } from "../lib/icons.js";

bootPage({ stars: false });

const GENRES = [["Hip-Hop/Rap", "#ff8a65"], ["Electronic", "#4dd0e1"], ["Pop", "#f48fb1"], ["R&B/Soul", "#b39ddb"], ["Lo-Fi", "#a5d6a7"], ["Rock", "#ef9a9a"],
    ["Alternative", "#ffcc80"], ["Trap", "#90caf9"], ["House", "#80cbc4"], ["Country", "#e6c28b"], ["Jazz", "#ce93d8"], ["Classical", "#c5cae9"]];
const player = shell.player;
const $ = (id) => document.getElementById(id);
const all = (selector) => document.querySelectorAll(selector);
const body = $("body"), view = $("view"), search = $("search");

const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
};
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Artwork with a note behind it, so a missing or blocked image never shows a broken picture. */
function cover(art, className = "cover") {
    const node = el("span", { className, innerHTML: icon("m-note") });
    paintCover(node, art);
    return node;
}
function paintCover(node, art) {
    if (node.dataset.art === art) return;
    node.dataset.art = art;
    node.querySelector("img")?.remove();
    if (!art) return;
    const image = el("img", { src: art, alt: "", loading: "lazy" });
    image.addEventListener("error", () => image.remove());
    node.append(image);
}

function iconButton(glyph, label, run, className = "ib") {
    const button = el("button", { className, type: "button", ariaLabel: label, innerHTML: icon(glyph) });
    button.addEventListener("click", run);
    return button;
}
function textButton(label, glyph, run, className = "pill") {
    const button = el("button", { className, type: "button", innerHTML: glyph ? icon(glyph) : "" });
    button.append(label);
    button.addEventListener("click", run);
    return button;
}

// ---------- library ----------

const list = (key) => read(key, []);
const isLiked = (track) => list("musicLikes").some((other) => other.id === track?.id);
function toggleLike(track) {
    if (!track || track.src) return track && toast("songs from your device can't be saved");
    const others = list("musicLikes").filter((other) => other.id !== track.id);
    write("musicLikes", isLiked(track) ? others : [track, ...others]);
    paintLikes();
}
function paintLikes() {
    for (const button of all("[data-like]")) button.classList.toggle("on", isLiked(player.state().track));
    for (const button of all(".row-like")) button.classList.toggle("on", list("musicLikes").some((other) => String(other.id) === button.dataset.id));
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
            if (page.name === "library") render();
        },
    });
}

// ---------- track menu ----------

const menu = $("menu");
function closeMenu() { menu.hidden = true; }
function openMenu(track, anchor, playlistId) {
    const item = (label, run) => {
        const button = el("button", { type: "button", role: "menuitem", textContent: label });
        button.addEventListener("click", () => { closeMenu(); run(); });
        return button;
    };
    const items = [
        item("play next", () => player.add(track, { next: true })),
        item("add to queue", () => player.add(track)),
    ];
    if (!track.src) {
        for (const playlist of list("musicPlaylists")) items.push(item(`add to ${playlist.title}`, () => addToPlaylist(track, playlist.id)));
        items.push(item("add to new playlist", () => newPlaylist(track)));
        if (track.artistId) items.push(item("go to artist", () => openArtist(track)));
    }
    if (playlistId) items.push(item("remove from this playlist", () => {
        const playlists = list("musicPlaylists");
        const target = playlists.find((playlist) => playlist.id === playlistId);
        target.tracks = target.tracks.filter((other) => other.id !== track.id);
        write("musicPlaylists", playlists);
        render();
    }));
    menu.replaceChildren(...items);
    menu.hidden = false;
    const box = anchor.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(box.right, innerWidth) - menu.offsetWidth)}px`;
    menu.style.top = `${box.bottom + menu.offsetHeight + 8 > innerHeight ? Math.max(8, box.top - menu.offsetHeight - 4) : box.bottom + 4}px`;
    items[0].focus({ preventScroll: true });
}
document.addEventListener("pointerdown", (event) => { if (!menu.contains(event.target)) closeMenu(); });
function openArtist(track) {
    closeNowPlaying();
    open_("detail", { kind: "artist", id: track.artistId, title: track.artist, subtitle: "artist", art: "" });
}

// ---------- rows, cards, shelves ----------

function trackRows(songs, { playlistId, onPick } = {}) {
    return el("ol", { className: "tracks" }, ...songs.map((track, index) => {
        const pick = el("button", { className: "pick", type: "button" }, cover(track.art),
            el("span", { className: "names" }, el("strong", { textContent: track.title }), el("span", { textContent: track.artist })));
        pick.addEventListener("click", () => (onPick ? onPick(index) : player.play(songs, index)));
        const like = iconButton("heart", `like ${track.title}`, () => toggleLike(track), "ib row-like");
        like.dataset.id = track.id;
        like.hidden = Boolean(track.src);
        const more = iconButton("more", `more for ${track.title}`, () => openMenu(track, more, playlistId));
        const item = el("li", { className: "track" }, pick, like, el("span", { className: "length", textContent: track.duration ? clock(track.duration) : "" }), more);
        item.dataset.id = track.id;
        item.classList.toggle("current", player.state().track?.id === track.id);
        item.addEventListener("contextmenu", (event) => { event.preventDefault(); openMenu(track, more, playlistId); });
        return item;
    }));
}

function card(entry, onPlay, onOpen) {
    const open = el("button", { className: "card-open", type: "button" }, cover(entry.art), el("strong", { textContent: entry.title }), el("span", { textContent: entry.subtitle ?? entry.artist }));
    open.addEventListener("click", onOpen);
    return el("div", { className: `card ${entry.kind ?? "song"}` }, open, iconButton("play", `play ${entry.title}`, onPlay, "ib card-play"));
}
const songCards = (songs) => songs.map((track, index) => card(track, () => player.play(songs, index), () => player.play(songs, index)));
const listCards = (entries) => entries.map((entry) => card(entry, () => playCollection(entry), () => open_("detail", entry)));

async function playCollection(entry) {
    try {
        const songs = await collection(entry);
        if (!songs.length) return toast("nothing to play there");
        player.play(songs, 0);
    } catch (error) {
        console.warn(`music: ${error.message}`);
        toast("couldn't load that one");
    }
}

function empty(glyph, title, text, ...actions) {
    return el("div", { className: "empty" }, el("span", { innerHTML: icon(glyph) }), el("strong", { textContent: title }), el("p", { textContent: text }), ...actions);
}

/** A block that loads on its own: spinner, then content, or an error with retry. */
function later(load, draw) {
    const holder = el("div", { className: "later" });
    const run = async () => {
        holder.replaceChildren(el("div", { className: "spinner", role: "status", ariaLabel: "loading" }));
        try {
            const data = await load();
            holder.replaceChildren(...[draw(data)].flat().filter(Boolean));
            paintLikes();
        } catch (error) {
            console.warn(`music: ${error.message}`);
            holder.replaceChildren(empty("warn", "couldn't reach audius", "it may be down or blocked on this network.", textButton("try again", "reload", run)));
        }
    };
    run();
    return holder;
}

function shelf(title, content) {
    return el("section", { className: "shelf" }, el("h2", { textContent: title }), content);
}
const strip = (cards) => (cards.length ? el("div", { className: "strip" }, ...cards) : el("p", { className: "hint", textContent: "nothing here right now" }));

// ---------- pages ----------

let page = { name: "home", data: null };
const trail = [];
let filter = "all";
let libraryTab = "liked";

function open_(name, data = null) {
    if (page.name !== name || page.data !== data) trail.push(page);
    page = { name, data };
    view.scrollTop = 0;
    render();
}
function back() {
    page = trail.pop() ?? { name: "home", data: null };
    render();
}

const pages = {
    home() {
        const hour = new Date().getHours();
        const greeting = hour < 5 ? "still up?" : hour < 12 ? "good morning" : hour < 18 ? "good afternoon" : "good evening";
        const recent = list("musicRecent");
        return [
            el("header", { className: "hello" }, el("h1", { textContent: greeting }), el("p", { textContent: "fresh music, picked from audius" })),
            recent.length && shelf("play it again", strip(songCards(recent.slice(0, 14)))),
            shelf("trending songs", later(() => tracks(), (songs) => strip(songCards(songs.slice(0, 20))))),
            shelf("trending playlists", later(trendingPlaylists, (entries) => strip(listCards(entries)))),
            shelf("hip-hop", later(() => tracks({ genre: "Hip-Hop/Rap" }), (songs) => strip(songCards(songs.slice(0, 16))))),
            shelf("electronic", later(() => tracks({ genre: "Electronic" }), (songs) => strip(songCards(songs.slice(0, 16))))),
        ];
    },

    search() {
        const query = search.value.trim();
        if (!query) {
            const recent = list("musicSearches");
            return [
                recent.length && shelf("recent searches", el("div", { className: "chips" }, ...recent.map((text) => textButton(text, "history", () => { search.value = text; render(); })))),
                shelf("browse genres", el("div", { className: "genres" }, ...GENRES.map(([name, color]) => {
                    const tile = textButton(name.toLowerCase(), "", () => open_("genre", name), "genre");
                    tile.style.setProperty("--genre", color);
                    return tile;
                }))),
            ];
        }
        const chips = el("div", { className: "chips", role: "tablist" }, ...["all", "songs", "artists", "playlists"].map((name) => {
            const chip = textButton(name, "", () => { filter = name; render(); });
            chip.role = "tab";
            chip.setAttribute("aria-selected", name === filter);
            return chip;
        }));
        const songs = () => later(() => tracks({ query }), (found) => {
            if (!found.length) return empty("search", "no songs found", "try different words.");
            if (filter === "songs") return trackRows(found);
            const [top] = found;
            const pick = el("button", { className: "top-result", type: "button" }, cover(top.art), el("strong", { textContent: top.title }), el("span", { textContent: `song · ${top.artist}` }));
            pick.addEventListener("click", () => player.play(found, 0));
            return el("div", { className: "results-top" }, shelf("top result", pick), shelf("songs", trackRows(found.slice(0, 5), { onPick: (index) => player.play(found, index) })));
        });
        const artists = () => shelf("artists", later(() => searchArtists(query), (found) => strip(listCards(found))));
        const playlists = () => shelf("playlists", later(() => searchPlaylists(query), (found) => strip(listCards(found))));
        return [chips, ...(filter === "songs" ? [songs()] : filter === "artists" ? [artists()] : filter === "playlists" ? [playlists()] : [songs(), artists(), playlists()])];
    },

    genre() {
        const name = page.data;
        return [
            iconButton("back", "back", back, "ib tonal back"),
            el("h1", { textContent: name.toLowerCase() }),
            later(() => tracks({ genre: name }), (songs) => [
                el("div", { className: "actions" }, textButton("play", "play", () => player.play(songs), "pill solid"), textButton("shuffle", "shuffle", () => player.play(songs, 0, { random: true }))),
                trackRows(songs),
            ]),
        ];
    },

    detail() {
        const entry = page.data;
        const mine = String(entry.id).startsWith("mine:");
        const saved = () => list("musicSaved").some((other) => other.id === entry.id);
        const save = textButton(saved() ? "saved" : "save", "heart", () => {
            const others = list("musicSaved").filter((other) => other.id !== entry.id);
            write("musicSaved", saved() ? others : [entry, ...others]);
            save.lastChild.textContent = saved() ? "saved" : "save";
        });
        const head = (songs) => el("header", { className: "detail" }, cover(entry.art || songs[0]?.art || ""),
            el("div", {}, el("h1", { textContent: entry.title }), el("p", { textContent: `${mine ? "your playlist" : entry.subtitle} · ${songs.length} ${songs.length === 1 ? "song" : "songs"}` }),
                el("div", { className: "actions" },
                    songs.length && textButton("play", "play", () => player.play(songs), "pill solid"),
                    songs.length && textButton("shuffle", "shuffle", () => player.play(songs, 0, { random: true })),
                    mine ? textButton("delete", "trash", () => {
                        write("musicPlaylists", list("musicPlaylists").filter((other) => other.id !== entry.id));
                        back();
                    }) : save)));
        const draw = (songs) => [head(songs), songs.length ? trackRows(songs, { playlistId: mine ? entry.id : undefined }) : empty("m-note", "nothing in here yet", "use the three dots on a song to add it.")];
        return [
            iconButton("back", "back", back, "ib tonal back"),
            ...(mine ? draw(list("musicPlaylists").find((other) => other.id === entry.id)?.tracks ?? []) : [later(() => collection(entry), draw)]),
        ];
    },

    library() {
        const tabs = [["liked", "liked songs", "heart"], ["playlists", "playlists", "library"], ["saved", "saved", "star"], ["history", "history", "history"], ["device", "on this device", "m-note"]];
        const chips = el("div", { className: "chips", role: "tablist" }, ...tabs.map(([id, label, glyph]) => {
            const chip = textButton(label, glyph, () => { libraryTab = id; render(); });
            chip.role = "tab";
            chip.setAttribute("aria-selected", id === libraryTab);
            return chip;
        }));
        const songs = (found) => [
            el("div", { className: "actions" }, textButton("play", "play", () => player.play(found), "pill solid"), textButton("shuffle", "shuffle", () => player.play(found, 0, { random: true })),
                el("span", { className: "hint", textContent: `${found.length} ${found.length === 1 ? "song" : "songs"}` })),
            trackRows(found),
        ];
        let content;
        if (libraryTab === "liked") {
            const found = list("musicLikes");
            content = found.length ? songs(found) : empty("heart", "no liked songs yet", "tap the heart on any song and it lands here.");
        } else if (libraryTab === "playlists") {
            const mine = list("musicPlaylists").map((entry) => ({ kind: "playlist", id: entry.id, title: entry.title, subtitle: `${entry.tracks.length} songs`, art: entry.tracks[0]?.art ?? "" }));
            content = [
                el("div", { className: "actions" }, textButton("new playlist", "plus", () => newPlaylist(), "pill solid")),
                el("div", { className: "grid" }, ...mine.map((entry) => card(entry, () => {
                    const found = list("musicPlaylists").find((other) => other.id === entry.id).tracks;
                    if (found.length) player.play(found);
                }, () => open_("detail", entry)))),
            ];
        } else if (libraryTab === "saved") {
            const found = list("musicSaved");
            content = found.length ? el("div", { className: "grid" }, ...listCards(found)) : empty("star", "nothing saved yet", "save artists and playlists to find them here.");
        } else if (libraryTab === "history") {
            const found = list("musicRecent");
            content = found.length
                ? [el("div", { className: "actions" }, textButton("clear history", "trash", () => { write("musicRecent", []); render(); })), trackRows(found)]
                : empty("history", "nothing played yet", settings.get("saveHistory") ? "songs you play show up here." : "history is off in settings, so nothing gets written down.");
        } else {
            const found = player.localFiles();
            const add = el("div", { className: "actions" }, textButton("add files", "plus", () => $("files").click(), "pill solid"));
            content = found.length ? [add, trackRows([...found])] : [add, empty("m-note", "no local music", "add songs from this device. they stay on it and are forgotten when the browser closes.")];
        }
        return [el("h1", { textContent: "library" }), chips, ...[content].flat()];
    },
};

function render() {
    closeMenu();
    $("query").hidden = page.name !== "search";
    body.replaceChildren(...pages[page.name]().filter(Boolean));
    for (const button of all(".nav-item[data-page]")) button.classList.toggle("on", button.dataset.page === page.name);
    paintLikes();
}

for (const button of all(".nav-item[data-page]")) button.addEventListener("click", () => { trail.length = 0; page = { name: button.dataset.page, data: null }; view.scrollTop = 0; render(); });
$("find").addEventListener("click", focusSearch);
$("to-settings").addEventListener("click", () => go("jxmath://settings"));
function focusSearch() {
    closeNowPlaying();
    if (page.name !== "search") open_("search");
    search.focus();
}

let typing = 0;
search.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => { if (page.name === "search") render(); }, 450);
});
search.addEventListener("change", () => {
    const text = search.value.trim();
    if (text && settings.get("saveHistory")) write("musicSearches", [text, ...list("musicSearches").filter((other) => other !== text)].slice(0, 8));
});

$("files").addEventListener("change", (event) => {
    player.addFiles([...event.target.files]);
    event.target.value = "";
    render();
});

// ---------- player controls ----------

const controls = [...all("[data-controls]")].map((holder) => {
    const parts = {
        shuffle: iconButton("shuffle", "shuffle", () => player.setShuffle(!player.state().shuffle)),
        previous: iconButton("skip-prev", "previous", () => player.previous(), "ib skip"),
        toggle: iconButton("play", "play or pause", () => player.toggle(), "play-button"),
        next: iconButton("skip-next", "next", () => player.next(), "ib skip"),
        repeat: iconButton("repeat", "repeat", () => player.cycleRepeat()),
    };
    holder.append(...Object.values(parts));
    return parts;
});

/** The seek bar: the part already played is a wave that moves while the song does. */
function waveBar(holder) {
    holder.innerHTML = '<svg preserveAspectRatio="none"><path class="played"/><line class="rest" y1="50%" y2="50%" x2="100%"/></svg><i></i>';
    holder.tabIndex = 0;
    holder.role = "slider";
    holder.ariaLabel = "seek";
    const [svg, thumb] = holder.children, [path, rest] = svg.children;
    let at = 0, phase = 0, dragging = false;
    const draw = (moving) => {
        const width = holder.clientWidth, middle = holder.clientHeight / 2;
        if (!width) return;
        const end = at * width;
        const height = moving ? (holder.classList.contains("large") ? 4 : 3) : 0;
        if (moving) phase += 0.09;
        let d = "";
        for (let x = 0; x <= end; x += 3) d += `${d ? "L" : "M"}${x} ${middle + Math.sin(x / 6 - phase) * height} `;
        path.setAttribute("d", d || `M0 ${middle}`);
        rest.setAttribute("x1", Math.min(width, end + 8));
        thumb.style.left = `${end}px`;
    };
    const seekTo = (clientX) => {
        const box = holder.getBoundingClientRect();
        at = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
        player.seek(at * player.state().duration);
    };
    holder.addEventListener("pointerdown", (event) => { dragging = true; holder.setPointerCapture(event.pointerId); seekTo(event.clientX); });
    holder.addEventListener("pointermove", (event) => { if (dragging) seekTo(event.clientX); });
    holder.addEventListener("pointerup", () => { dragging = false; });
    holder.addEventListener("keydown", (event) => {
        const step = { ArrowLeft: -5, ArrowRight: 5 }[event.key];
        if (!step || event.ctrlKey) return;
        event.preventDefault();
        player.seek(Math.max(0, player.state().time + step));
    });
    return {
        set(time, duration) {
            if (!dragging) at = duration ? Math.min(1, time / duration) : 0;
            holder.setAttribute("aria-valuetext", `${clock(time)} of ${clock(duration)}`);
        },
        draw,
    };
}
const waves = [...all("[data-wave]")].map(waveBar);
const calm = () => document.documentElement.dataset.motion === "reduced";
let frame = 0;
function animate() {
    const { playing } = player.state();
    for (const wave of waves) wave.draw(playing && !calm());
    frame = requestAnimationFrame(animate);
}
animate();

$("volume").value = player.state().volume;
$("volume").addEventListener("input", (event) => player.volume(Number(event.target.value)));
let loudness = player.state().volume || 0.8;
for (const button of all("[data-mute]")) button.addEventListener("click", () => {
    const { volume } = player.state();
    if (volume) loudness = volume;
    player.volume(volume ? 0 : loudness);
    $("volume").value = volume ? 0 : loudness;
});
for (const button of all("[data-like]")) button.addEventListener("click", () => toggleLike(player.state().track));

// ---------- now playing ----------

const np = $("np");
let tab = "lyrics";
function openNowPlaying() {
    np.hidden = false;
    paintTab();
    lit = -1;
    follow(player.state().time);
}
function closeNowPlaying() { np.hidden = true; }
for (const button of all("[data-open]")) button.addEventListener("click", openNowPlaying);
$("np-close").addEventListener("click", closeNowPlaying);
$("np-artist").addEventListener("click", () => {
    const { track } = player.state();
    if (track?.artistId) openArtist(track);
});

function paintTab() {
    for (const button of all(".np-side [data-tab]")) button.setAttribute("aria-selected", button.dataset.tab === tab);
    $("queue").hidden = tab !== "queue";
    $("lyrics").hidden = tab !== "lyrics";
    if (tab === "queue") drawQueue();
    else { lit = -1; follow(player.state().time); }
}
for (const button of all(".np-side [data-tab]")) button.addEventListener("click", () => { tab = button.dataset.tab; paintTab(); });

function drawQueue() {
    const { queue, index } = player.state();
    const rows = trackRows([...queue], { onPick: (at) => player.playAt(at) });
    [...rows.children].forEach((row, at) => { row.classList.toggle("done", at < index); row.classList.toggle("current", at === index); });
    $("queue").replaceChildren(...rows.children);
    paintLikes();
}

// ---------- lyrics ----------

const lines = $("lines"), note = $("lyrics-note");
const found = new Map(); // track id -> result, so replaying a song doesn't ask again
let wordsFor = null;
let words = null;
let lit = -1;

function sayLyrics(message, retry) {
    note.replaceChildren(...(message ? [el("span", { textContent: message })] : []));
    if (retry) note.append(textButton("retry", "reload", retry));
}

async function loadLyrics(track) {
    wordsFor = track.id;
    words = null;
    lit = -1;
    lines.replaceChildren();
    if (track.src) return sayLyrics("no lyrics for songs from your device.");
    sayLyrics("looking for lyrics...");
    try {
        if (!found.has(track.id)) found.set(track.id, await lyrics(track));
    } catch (error) {
        console.warn(`lyrics: ${error.message}`);
        if (wordsFor === track.id) sayLyrics("couldn't reach the lyrics site.", () => loadLyrics(track));
        return;
    }
    if (wordsFor !== track.id) return;
    words = found.get(track.id);
    if (!words) return sayLyrics("no lyrics for this one.");
    if (words.instrumental) return sayLyrics("this one's an instrumental.");
    sayLyrics(words.synced ? "" : "these lyrics aren't timed, so they won't follow along.");
    lines.classList.toggle("synced", words.synced);
    lines.replaceChildren(...words.lines.map((line) => {
        if (!words.synced) return el("li", { textContent: line.text });
        const jump = el("button", { type: "button", textContent: line.text || "♪" });
        jump.addEventListener("click", () => player.seek(line.time));
        return el("li", {}, jump);
    }));
    $("lyrics").scrollTop = 0;
    follow(player.state().time);
}

// keep the line being sung lit and in the middle
function follow(time) {
    if (!words?.synced || np.hidden || tab !== "lyrics") return;
    let now = -1;
    while (now + 1 < words.lines.length && words.lines[now + 1].time <= time + 0.2) now += 1;
    if (now === lit) return;
    lit = now;
    [...lines.children].forEach((item, index) => {
        item.classList.toggle("now-line", index === now);
        item.classList.toggle("sung", index < now);
    });
    const item = lines.children[Math.max(now, 0)], box = $("lyrics");
    if (item) box.scrollTo({ top: item.offsetTop - box.clientHeight * 0.3, behavior: calm() ? "auto" : "smooth" });
}

// ---------- keeping the page in step with the player ----------

let shownTrack = null;
let shownVersion = -1;

function update({ track, playing, time, duration, shuffle, repeat, version, buffering, volume }) {
    $("mini").hidden = !track;
    view.classList.toggle("has-mini", Boolean(track));
    if (!track) return;
    for (const node of all("[data-title]")) node.textContent = track.title;
    for (const node of all("[data-artist]")) node.textContent = track.artist;
    for (const node of all("[data-cover]")) { paintCover(node, track.art); node.classList.toggle("playing", playing); }
    for (const node of all("[data-elapsed]")) node.textContent = clock(time);
    for (const node of all("[data-length]")) node.textContent = clock(duration);
    for (const wave of waves) wave.set(time, duration);
    for (const parts of controls) {
        parts.toggle.innerHTML = icon(playing ? "pause" : "play");
        parts.toggle.classList.toggle("playing", playing);
        parts.toggle.classList.toggle("buffering", buffering && playing);
        parts.shuffle.classList.toggle("on", shuffle);
        parts.repeat.classList.toggle("on", repeat > 0);
        parts.repeat.innerHTML = icon(repeat === 2 ? "repeat-one" : "repeat");
        parts.repeat.ariaLabel = ["repeat is off", "repeating all", "repeating this song"][repeat];
    }
    for (const button of all("[data-mute]")) button.innerHTML = icon(volume ? "volume" : "volume-off");

    if (wordsFor !== track.id) loadLyrics(track);
    else follow(time);

    if (shownTrack !== track.id || shownVersion !== version) {
        const art = $("backdrop");
        art.style.backgroundImage = track.art ? `url(${JSON.stringify(track.art)})` : "";
        for (const item of all("#body .track")) item.classList.toggle("current", item.dataset.id === String(track.id));
        shownTrack = track.id;
        shownVersion = version;
        if (!np.hidden && tab === "queue") drawQueue();
        paintLikes();
    }
}
const stop = player.subscribe(update);
window.addEventListener("pagehide", () => { stop(); cancelAnimationFrame(frame); });

document.addEventListener("keydown", (event) => {
    const writing = event.target.closest("input, textarea, [contenteditable]");
    if (event.key === "Escape") {
        if (!menu.hidden) return closeMenu();
        if (!np.hidden) return closeNowPlaying();
        if (trail.length) return back();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") { event.preventDefault(); return focusSearch(); }
    if (event.ctrlKey && event.key === "ArrowRight") return player.next();
    if (event.ctrlKey && event.key === "ArrowLeft") return player.previous();
    if (event.key === " " && !writing && !event.target.closest("button")) { event.preventDefault(); player.toggle(); }
});

render();
