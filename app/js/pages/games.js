import { bootPage, prefetchOnHover, shell } from "./boot.js";
import { loadCatalog, SOURCES } from "../lib/games.js";
import { read, write } from "../lib/store.js";
import { settings } from "../lib/settings.js";
import { createCat } from "../lib/cat.js";
import { mountAds } from "../lib/ads.js";
import { icon } from "../lib/icons.js";
import { loadCover } from "../lib/covers.js";
import { gameUrl } from "../lib/url.js";

bootPage({ stars: false });

const EAGER_COVERS = 40; // the first screens of covers load immediately, the rest as you scroll
const CHUNK = 100; // a multiple of 10, so every chunk fills whole rows
const AD_EVERY = 50; // one full-width ad row after every five rows of games
const RECENT_MAX = 40;

const grid = document.getElementById("grid");
const search = document.getElementById("search");
const filter = document.getElementById("filter");
const notice = document.getElementById("notice");
const sentinel = document.getElementById("sentinel");
const cat = createCat();

let all = [];
let visible = [];
let rendered = 0;
let favorites = new Set(read("gameFavorites", []));
let recent = read("gameRecent", []);

const skeleton = () => grid.replaceChildren(...Array.from({ length: 30 }, () => Object.assign(document.createElement("div"), { className: "card skeleton placeholder" })));

function showNotice(...nodes) {
    notice.replaceChildren(...nodes);
    notice.hidden = !nodes.length;
}

function retryNotice(message) {
    const retry = Object.assign(document.createElement("button"), { className: "btn", textContent: "retry" });
    retry.addEventListener("click", () => load(true));
    showNotice(Object.assign(document.createElement("span"), { textContent: message }), retry);
}

function launch(game, event) {
    recent = [game.id, ...recent.filter((id) => id !== game.id)].slice(0, RECENT_MAX);
    if (settings.get("saveHistory")) write("gameRecent", recent);
    shell.openGame(game, { background: event.ctrlKey || event.metaKey || event.button === 1 });
}

function card(game, index) {
    const element = document.createElement("button");
    element.className = "card";
    element.title = game.name;
    element.classList.add("skeleton"); // shimmers until the cover arrives, like Lyra
    const image = Object.assign(new Image(), { loading: index < EAGER_COVERS ? "eager" : "lazy", decoding: "async", alt: "", referrerPolicy: "no-referrer" });
    image.fetchPriority = index < EAGER_COVERS ? "high" : "auto";
    loadCover(image, element, game);
    const name = Object.assign(document.createElement("span"), { className: "name", textContent: game.name });
    const fav = document.createElement("span");
    fav.className = `fav${favorites.has(game.id) ? " on" : ""}`;
    fav.setAttribute("role", "button");
    fav.setAttribute("aria-label", "favorite");
    fav.innerHTML = icon(favorites.has(game.id) ? "star-fill" : "star");
    fav.addEventListener("mousedown", (event) => event.preventDefault()); // keep focus off the card so the star can hide again
    fav.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!favorites.delete(game.id)) favorites.add(game.id);
        write("gameFavorites", [...favorites]);
        fav.className = `fav${favorites.has(game.id) ? " on" : ""}`;
        fav.innerHTML = icon(favorites.has(game.id) ? "star-fill" : "star");
        if (filter.value === "favorites") apply();
    });
    element.append(image, name, fav);
    prefetchOnHover(element, () => gameUrl(game.url));
    element.addEventListener("click", (event) => launch(game, event));
    element.addEventListener("auxclick", (event) => { if (event.button === 1) launch(game, event); });
    return element;
}

function renderMore() {
    const next = visible.slice(rendered, rendered + CHUNK);
    const nodes = [];
    next.forEach((game, offset) => {
        nodes.push(card(game, rendered + offset));
        if ((rendered + offset + 1) % AD_EVERY === 0 && rendered + offset + 1 < visible.length) {
            const slot = Object.assign(document.createElement("aside"), { className: "ad" });
            slot.dataset.ad = "games-feed";
            nodes.push(slot);
        }
    });
    grid.append(...nodes);
    mountAds(grid);
    rendered += next.length;
}

function apply() {
    const query = search.value.trim().toLowerCase();
    const mode = filter.value;
    let pool = all;
    if (mode === "favorites") pool = all.filter((game) => favorites.has(game.id));
    else if (mode === "recent") pool = recent.map((id) => all.find((game) => game.id === id)).filter(Boolean);
    else if (mode !== "all") pool = all.filter((game) => game.sources.includes(mode));
    visible = query ? pool.filter((game) => game.name.toLowerCase().includes(query)) : pool;

    rendered = 0;
    grid.replaceChildren();
    if (!visible.length) {
        grid.append(Object.assign(document.createElement("p"), {
            className: "empty",
            textContent: mode === "favorites" && !query ? "star a game to find it here" : mode === "recent" && !query ? "games you play show up here" : "no games match that",
        }));
        return;
    }
    renderMore();
}

function buildFilter() {
    const chosen = filter.value || "all";
    const counts = Object.fromEntries(SOURCES.map((source) => [source.key, all.filter((game) => game.sources.includes(source.key)).length]));
    filter.replaceChildren(
        new Option("all games", "all"),
        new Option("favorites", "favorites"),
        new Option("recently played", "recent"),
        ...SOURCES.filter((source) => counts[source.key]).map((source) => new Option(`${source.key} (${counts[source.key].toLocaleString("en-US")})`, source.key)),
    );
    filter.value = [...filter.options].some((option) => option.value === chosen) ? chosen : "all";
}

function show({ games }) {
    all = games;
    search.disabled = false;
    search.placeholder = `search through ${games.length.toLocaleString("en-US")} games`;
    buildFilter();
    apply();
}

async function load(force = false) {
    search.disabled = true;
    search.placeholder = "loading games...";
    skeleton();
    cat.set("loading", "loading games...");
    showNotice(cat.element);
    try {
        // show games as each source arrives, then settle on the final result
        const { games, failed } = await loadCatalog({ force, onUpdate: (snapshot) => { if (snapshot.games.length) show(snapshot); } });
        if (games.length) show({ games });
        if (!games.length) {
            search.placeholder = "games unavailable";
            grid.replaceChildren();
            retryNotice("couldn't load any games. check the proxy server in settings.");
        } else if (failed.length) retryNotice(`${failed.join(", ")} didn't load, so some games are missing.`);
        else showNotice();
    } catch (error) {
        console.error(error);
        grid.replaceChildren();
        search.placeholder = "games unavailable";
        retryNotice("couldn't load games.");
    }
}

new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && rendered < visible.length) renderMore();
}, { rootMargin: "800px" }).observe(sentinel);

search.addEventListener("input", apply);
filter.addEventListener("change", apply);
load();
