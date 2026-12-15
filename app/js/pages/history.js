import { bootPage, go } from "./boot.js";
import { history } from "../lib/history.js";
import { settings } from "../lib/settings.js";
import { bookmarks } from "../lib/bookmarks.js";
import { quickFavicon } from "../lib/favicons.js";
import { hostOf } from "../lib/url.js";
import { icon } from "../lib/icons.js";
import { confirmDialog } from "../lib/ui.js";

bootPage({ stars: false });

const list = document.getElementById("list");
const search = document.getElementById("search");
const clear = document.getElementById("clear");

const dayLabel = (time) => {
    const date = new Date(time);
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 86_400_000);
    if (days === 0) return "today";
    if (days === 1) return "yesterday";
    return date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: days > 300 ? "numeric" : undefined });
};

function row(item) {
    const element = document.createElement("div");
    element.className = "entry";
    const favicon = quickFavicon(item.url);
    const time = Object.assign(document.createElement("time"), {
        textContent: new Date(item.ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
        dateTime: new Date(item.ts).toISOString(),
    });
    const mark = favicon ? Object.assign(new Image(), { src: favicon, alt: "" }) : Object.assign(document.createElement("span"), { className: "dot" });
    if (favicon) mark.addEventListener("error", () => mark.replaceWith(Object.assign(document.createElement("span"), { className: "dot" })), { once: true });
    const link = Object.assign(document.createElement("a"), { href: item.url, title: item.url });
    link.append(item.title || item.url);
    link.append(Object.assign(document.createElement("span"), { className: "host", textContent: hostOf(item.url) }));
    link.addEventListener("click", (event) => {
        event.preventDefault();
        go(item.url, event.ctrlKey || event.metaKey ? { newTab: true } : {});
    });
    link.addEventListener("auxclick", (event) => { if (event.button === 1) { event.preventDefault(); go(item.url, { newTab: true }); } });
    const remove = Object.assign(document.createElement("button"), { ariaLabel: "delete from history", innerHTML: icon("trash") });
    remove.addEventListener("click", () => history.remove(item.id));
    element.append(time, mark, link, remove);
    return element;
}

function render() {
    const query = search.value.trim().toLowerCase();
    const items = history.list().filter((item) => !query || item.url.toLowerCase().includes(query) || item.title.toLowerCase().includes(query));
    clear.disabled = !history.list().length;
    if (!items.length) {
        list.replaceChildren(Object.assign(document.createElement("p"), { className: "none", textContent: query ? "nothing matches that" : settings.get("saveHistory") ? "pages you visit show up here" : "history is off. turn it back on in settings." }));
        return;
    }
    const nodes = [];
    let label = "";
    for (const item of items) {
        const day = dayLabel(item.ts);
        if (day !== label) {
            label = day;
            nodes.push(Object.assign(document.createElement("h2"), { className: "day", textContent: day }));
        }
        nodes.push(row(item));
    }
    list.replaceChildren(...nodes);
}

// bookmarks (the star in the address bar) sit above the history
const saved = Object.assign(document.createElement("div"), { className: "saved" });
list.before(saved);
function renderSaved() {
    saved.replaceChildren(...bookmarks.list().map((item) => {
        const open = Object.assign(document.createElement("button"), { className: "btn", textContent: item.name, title: item.url });
        open.addEventListener("click", () => go(item.url));
        const drop = Object.assign(document.createElement("button"), { className: "btn drop", innerHTML: icon("close"), ariaLabel: `remove bookmark ${item.name}` });
        drop.addEventListener("click", () => bookmarks.remove(item.id));
        const pair = document.createElement("span");
        pair.append(open, drop);
        return pair;
    }));
}
bookmarks.watch(renderSaved);
renderSaved();

clear.addEventListener("click", () => confirmDialog({
    title: "clear history?",
    message: `this removes all ${history.list().length} pages from your history on this device.`,
    confirm: "clear all",
    danger: true,
    onConfirm: () => history.clear(),
}));
search.addEventListener("input", render);
history.watch(render);
render();
