import { bootPage, go, prefetchOnHover } from "./boot.js";
import { bookmarks } from "../lib/bookmarks.js";
import { settings } from "../lib/settings.js";
import { quickFavicon } from "../lib/favicons.js";
import { asset, icon } from "../lib/icons.js";
import { formDialog } from "../lib/ui.js";
import { attachSuggestions } from "../lib/suggest.js";

bootPage();

const MESSAGES = ["peak games boiiii", "yooooooo"];
const message = document.getElementById("message");
let current = Math.floor(Math.random() * MESSAGES.length);
message.textContent = MESSAGES[current];
message.addEventListener("click", () => {
    // any line but the one already showing
    current = (current + 1 + Math.floor(Math.random() * (MESSAGES.length - 1))) % MESSAGES.length;
    message.textContent = MESSAGES[current];
    message.classList.remove("swap");
    void message.offsetWidth; // restart the animation
    message.classList.add("swap");
});
const showMessage = () => { message.style.visibility = settings.get("messages") ? "visible" : "hidden"; };
showMessage();
settings.watch(showMessage);

const search = document.getElementById("search");
search.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && search.value.trim()) go(search.value);
});
attachSuggestions({ input: search, bar: search.closest(".search-bar"), onPick: (text) => go(text) });
search.focus({ preventScroll: true });

// ---------- bookmarks ----------

const tiles = document.getElementById("tiles");
const editButton = document.getElementById("edit");
let editing = false;

function iconFor(bookmark) {
    if (bookmark.icon) return Object.assign(new Image(), { className: "tile-icon brand", src: asset(bookmark.icon), alt: "" });
    const letter = Object.assign(document.createElement("span"), { className: "tile-icon", textContent: (bookmark.name[0] ?? "?").toUpperCase() });
    const image = Object.assign(new Image(), { className: "tile-icon", src: quickFavicon(bookmark.url), alt: "" });
    image.addEventListener("error", () => image.replaceWith(letter), { once: true });
    return image;
}

function tileFor(bookmark) {
    const item = document.createElement("li");
    item.className = "tile";
    const link = Object.assign(document.createElement("a"), { className: "tile-link", href: bookmark.url });
    const name = Object.assign(document.createElement("span"), { className: "tile-name", textContent: bookmark.name });
    link.append(iconFor(bookmark), name);
    link.addEventListener("click", (event) => {
        event.preventDefault();
        if (editing) return editDialog(bookmark);
        go(bookmark.url, event.ctrlKey || event.metaKey || event.button === 1 ? { newTab: true } : {});
    });
    prefetchOnHover(link, () => bookmark.url);
    link.addEventListener("auxclick", (event) => { if (event.button === 1) { event.preventDefault(); go(bookmark.url, { newTab: true }); } });

    const tools = document.createElement("div");
    tools.className = "tile-tools";
    tools.innerHTML = `<button aria-label="edit ${bookmark.name}">${icon("edit")}</button><button aria-label="remove ${bookmark.name}">${icon("close")}</button>`;
    tools.children[0].addEventListener("click", () => editDialog(bookmark));
    tools.children[1].addEventListener("click", () => bookmarks.remove(bookmark.id));
    item.append(link, tools);
    return item;
}

function normalize(url) {
    const text = url.trim();
    const full = /^https?:\/\//i.test(text) ? text : `https://${text}`;
    try { return new URL(full).href; } catch { return ""; }
}

function editDialog(bookmark) {
    formDialog({
        title: bookmark ? "edit bookmark" : "add bookmark",
        fields: [
            { name: "name", label: "name", value: bookmark?.name, placeholder: "my cool site" },
            { name: "url", label: "address", value: bookmark?.url, placeholder: "https://example.com" },
        ],
        onSave({ name, url }) {
            const href = normalize(url);
            if (!name || !href) return "enter a name and a valid address";
            const result = bookmark ? bookmarks.update(bookmark.id, { name, url: href }) : bookmarks.add({ name, url: href });
            return result.error;
        },
    });
}

function render() {
    const items = bookmarks.list().map(tileFor);
    if (bookmarks.list().length < bookmarks.max) {
        const add = document.createElement("li");
        add.className = "tile";
        add.innerHTML = `<button class="tile-add">${icon("plus")}<span class="tile-name">add</span></button>`;
        add.firstChild.addEventListener("click", () => editDialog());
        items.push(add);
    }
    tiles.replaceChildren(...items);
    tiles.closest(".bookmarks").style.setProperty("--count", items.length);
    tiles.classList.toggle("editing", editing);
}

editButton.addEventListener("click", () => {
    editing = !editing;
    editButton.textContent = editing ? "done" : "edit";
    render();
});

bookmarks.watch(render);
render();
