import { bootPage, go } from "./boot.js";
import { anime, movies, shows } from "../lib/media.js";
import { read, write } from "../lib/store.js";
import { openModal } from "../lib/ui.js";

bootPage({ stars: false });

const KINDS = ["movies", "shows", "anime", "my list"];
const LOADERS = { movies, shows, anime };

const kinds = document.getElementById("kinds");
const search = document.getElementById("search");
const results = document.getElementById("results");
const status = document.getElementById("status");
const more = document.getElementById("more");

let kind = KINDS.includes(read("watchTab", "")) ? read("watchTab", "") : "movies";
let page = 1;
let token = 0;
let timer = 0;

const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
};
const saved = () => read("watchList", []);

function open(item) {
    const dialog = el("div", { className: "modal details" });
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    const player = el("div");
    const actions = el("div", { className: "modal-actions" });
    let close;
    const button = (text, run, extra = "") => {
        const node = el("button", { className: `btn ${extra}`.trim(), textContent: text, type: "button" });
        node.addEventListener("click", () => run(node));
        actions.append(node);
    };

    if (item.embed) {
        button(item.embedLabel ?? "play", (node) => {
            const frame = el("iframe", { src: item.embed, allowFullscreen: true, title: item.title });
            frame.allow = "fullscreen; autoplay; encrypted-media; picture-in-picture";
            player.replaceChildren(frame);
            node.remove();
        }, "primary");
        button("player blocked? open in a tab", () => go(item.embed, { newTab: true }));
    }
    for (const link of item.links) button(link.label, () => go(link.url, { newTab: true }));
    const listed = () => saved().some((other) => other.key === item.key);
    button(listed() ? "remove from my list" : "add to my list", (node) => {
        const others = saved().filter((other) => other.key !== item.key);
        write("watchList", listed() ? others : [item, ...others]);
        node.textContent = listed() ? "remove from my list" : "add to my list";
        if (kind === "my list") load();
    });
    button("close", () => close());

    dialog.append(
        el("h2", { textContent: item.year ? `${item.title} (${item.year})` : item.title }),
        player,
        el("p", { className: "meta", textContent: item.meta ?? "" }),
        el("p", { textContent: item.summary.slice(0, 700) || "no description for this one" }),
        actions,
    );
    close = openModal(dialog);
}

function poster(item) {
    const art = item.art ? el("img", { src: item.art, alt: "", loading: "lazy", referrerPolicy: "no-referrer" }) : el("div", { className: "blank" });
    if (item.art) art.addEventListener("error", () => art.replaceWith(el("div", { className: "blank" })), { once: true });
    const card = el("button", { className: "poster", title: item.title }, art, el("span", { textContent: item.title }));
    card.addEventListener("click", () => open(item));
    return card;
}

function say(message, retry) {
    status.replaceChildren(...(message ? [el("span", { textContent: message })] : []));
    if (!retry) return;
    const button = el("button", { className: "btn", textContent: "retry" });
    button.addEventListener("click", retry);
    status.append(button);
}

async function load({ append = false } = {}) {
    const mine = ++token;
    const query = search.value.trim();
    page = append ? page + 1 : 1;
    more.hidden = true;
    if (!append) results.replaceChildren();

    if (kind === "my list") {
        const items = saved().filter((item) => item.title.toLowerCase().includes(query.toLowerCase()));
        results.replaceChildren(...items.map(poster));
        return say(items.length ? "" : "things you add show up here");
    }
    say("loading...");
    try {
        const items = await LOADERS[kind](query, page);
        if (mine !== token) return;
        results.append(...items.map(poster));
        say(results.children.length ? "" : "nothing matches that");
        more.hidden = !(kind === "movies" && items.length === 40);
    } catch (error) {
        if (mine !== token) return;
        console.warn(`${kind}: ${error.message}`);
        say(`couldn't load ${kind}. the source may be down or blocked here.`, () => load({ append }));
        if (append) page -= 1;
    }
}

for (const name of KINDS) {
    const tab = el("button", { textContent: name, role: "tab" });
    tab.setAttribute("aria-selected", name === kind);
    tab.addEventListener("click", () => {
        kind = name;
        write("watchTab", name);
        for (const other of kinds.children) other.setAttribute("aria-selected", other === tab);
        load();
    });
    kinds.append(tab);
}
search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(load, 350);
});
more.addEventListener("click", () => load({ append: true }));
load();
