import { bootPage, go } from "./boot.js";
import { BUILT_IN, extensions } from "../lib/extensions.js";
import { read, write } from "../lib/store.js";
import { confirmDialog, openModal, toast } from "../lib/ui.js";
import { PAGE_SIZE, browse, download, lookup, metadata, unsupported } from "../lib/userscripts.js";

bootPage({ stars: false });

const VIEWS = ["store", "installed", "my scripts"];
const SORTS = [["daily_installs", "trending"], ["total_installs", "most installed"], ["ratings", "top rated"], ["updated", "recently updated"], ["created", "new"]];
const SITES = [["", "every site"], ["youtube.com", "youtube"], ["google.com", "google"], ["discord.com", "discord"], ["roblox.com", "roblox"], ["twitch.tv", "twitch"], ["reddit.com", "reddit"], ["tiktok.com", "tiktok"]];

const [views, search, sort, sites, status, cards, more] = ["views", "search", "sort", "sites", "status", "cards", "more"].map((id) => document.getElementById(id));

let view = VIEWS.includes(read("extensionsView", "")) ? read("extensionsView", "") : "store";
let site = "";
let page = 1;
let token = 0;
let timer = 0;

const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
};
const button = (text, run, kind = "") => {
    const node = el("button", { className: `btn ${kind}`.trim(), textContent: text, type: "button" });
    node.addEventListener("click", run);
    return node;
};
const count = new Intl.NumberFormat("en", { notation: "compact" });
const installed = (sid) => extensions.list().installed.find((item) => item.sid === sid);

function toggle(item) {
    const node = el("button", { className: "switch", role: "switch", ariaLabel: item.name, type: "button" });
    node.setAttribute("aria-checked", extensions.list().on.includes(item.id));
    node.addEventListener("click", () => extensions.toggle(item.id));
    return node;
}

// a stable colour per name stands in for an icon
function badge(name) {
    let hue = 0;
    for (const char of name) hue = (hue * 31 + char.codePointAt(0)) % 360;
    const node = el("span", { className: "badge", textContent: (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase() });
    node.style.background = `hsl(${hue} 55% 42%)`;
    return node;
}

function card(item, note, controls, open) {
    const title = el(open ? "button" : "div", { className: "card-head" }, badge(item.name),
        el("span", { className: "card-title" }, el("strong", { textContent: item.name }), el("small", { textContent: note })));
    if (open) {
        title.type = "button";
        title.addEventListener("click", open);
    }
    return el("article", { className: "card" }, title, el("p", { textContent: item.about || "no description" }), el("div", { className: "card-foot" }, ...controls));
}

function say(message, retry) {
    status.replaceChildren(...(message ? [el("span", { textContent: message })] : []));
    if (retry) status.append(button("retry", retry));
}

// ---------- install ----------

async function install(script, control) {
    const label = control.textContent;
    control.disabled = true;
    control.textContent = "adding...";
    try {
        const item = await download(script);
        if (!extensions.install(item)) throw new Error("there's no room left to store it. remove something first");
        toast(`${script.name} added. reload a page to use it`);
    } catch (error) {
        console.warn(`install failed: ${error.message}`);
        toast(`couldn't add it: ${error.message}`);
        control.disabled = false;
        control.textContent = label;
    }
}

function installButton(script) {
    const have = installed(script.sid);
    if (have) return button("remove", () => extensions.remove(have.id), "danger");
    const node = button("add", () => install(script, node), "primary");
    return node;
}

const ratings = (script) => (script.good + script.bad ? `${Math.round((100 * script.good) / (script.good + script.bad))}% liked` : "no ratings yet");

function details(script) {
    const dialog = el("div", { className: "modal details" });
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    const facts = el("p", { className: "meta", textContent: [script.author && `by ${script.author}`, script.version && `v${script.version}`, `${count.format(script.installs)} installs`, ratings(script), script.license].filter(Boolean).join(" · ") });
    const reach = el("p", { className: "meta", textContent: "reading the code..." });
    const code = el("details", { hidden: true }, el("summary", { textContent: "see the code" }));
    let close;
    const actions = el("div", { className: "modal-actions" });
    const draw = () => actions.replaceChildren(
        button("view on greasy fork", () => { close(); go(script.page, { newTab: true }); }),
        button("close", () => close()),
        installButton(script),
    );
    dialog.append(
        el("h2", { textContent: script.name }), facts,
        el("p", { textContent: script.about || "no description" }), reach, code,
        el("p", { className: "hint", textContent: "Anyone can publish to Greasy Fork. A script can see and change everything on the pages it runs on, so don't run one on a site you sign in to unless you trust it." }),
        actions,
    );
    draw();
    const stop = extensions.watch(draw);
    const shut = openModal(dialog);
    close = () => { stop(); shut(); };

    download(script).then((item) => {
        const missing = unsupported(metadata(item.code));
        reach.textContent = `runs on ${item.match.length ? item.match.slice(0, 6).join(", ") + (item.match.length > 6 ? " and more" : "") : "every site"}`;
        if (missing.length) reach.textContent += `. uses ${missing.join(", ")}, which only a real browser extension has, so parts may not work.`;
        code.append(el("pre", { textContent: item.code.slice(0, 20_000) }));
        code.hidden = false;
    }).catch((error) => { reach.textContent = `couldn't read the code: ${error.message}`; });
}

const storeCard = (script) => card(script, `${count.format(script.installs)} installs · ${ratings(script)}`,
    [button("details", () => details(script)), installButton(script)], () => details(script));

let shown = [];

async function loadStore({ append = false } = {}) {
    const mine = ++token;
    page = append ? page + 1 : 1;
    more.hidden = true;
    if (!append) {
        shown = [];
        cards.replaceChildren();
    }
    say("loading...");
    try {
        const list = await browse({ query: search.value.trim(), site, sort: sort.value, page });
        if (mine !== token) return;
        shown.push(...list);
        cards.append(...list.map(storeCard));
        say(shown.length ? "" : "nothing matches that");
        more.hidden = list.length < PAGE_SIZE;
    } catch (error) {
        if (mine !== token) return;
        console.warn(`store: ${error.message}`);
        if (append) page -= 1;
        say("couldn't reach the store. it may be down or blocked here.", () => loadStore({ append }));
    }
}

// ---------- installed ----------

async function update(item, control) {
    control.disabled = true;
    control.textContent = "checking...";
    try {
        const latest = await lookup(item.sid);
        if (latest.updated === item.updated) toast(`${item.name} is up to date`);
        else {
            if (!extensions.install(await download(latest))) throw new Error("there's no room left to store it");
            toast(`${item.name} updated`);
        }
    } catch (error) {
        toast(`couldn't update: ${error.message}`);
    }
    control.disabled = false;
    control.textContent = "update";
}

const confirmRemove = (item) => confirmDialog({ title: `remove "${item.name}"?`, message: "this can't be undone.", confirm: "remove", danger: true, onConfirm: () => extensions.remove(item.id) });

/** Everything about something already added: where it runs, its code, and the switches. */
function installedDetails(item, builtIn = false) {
    const dialog = el("div", { className: "modal details" });
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    const on = () => extensions.list().on.includes(item.id);
    const facts = el("p", { className: "meta", textContent: builtIn ? "built in" : [item.author && `by ${item.author}`, item.version && `v${item.version}`, item.updated && `updated ${item.updated.slice(0, 10)}`].filter(Boolean).join(" · ") || "from the store" });
    const where = [].concat(item.match ?? []);
    const sites = where.length ? `${where.slice(0, 8).join(", ")}${where.length > 8 ? " and more" : ""}` : "every site";
    const reach = el("p", { className: "meta" });
    const state = el("p", { className: "meta" });
    const paint = () => {
        reach.textContent = `runs on ${sites}`;
        state.textContent = on() ? "switched on" : "switched off";
    };
    paint();
    const code = item.code ? el("details", {}, el("summary", { textContent: "see the code" }), el("pre", { textContent: item.code.slice(0, 20_000) })) : null;
    let close;
    const actions = el("div", { className: "modal-actions" });
    const draw = () => {
        paint();
        const nodes = [];
        if (!builtIn && item.page) nodes.push(button("view on greasy fork", () => { close(); go(item.page, { newTab: true }); }));
        nodes.push(button(on() ? "switch off" : "switch on", () => extensions.toggle(item.id)));
        if (!builtIn) {
            const check = button("update", () => update(item, check));
            nodes.push(check, button("remove", () => { close(); confirmRemove(item); }, "danger"));
        }
        nodes.push(button("close", () => close()));
        actions.replaceChildren(...nodes);
    };
    dialog.append(el("h2", { textContent: item.name }), facts, el("p", { textContent: item.about || "no description" }), reach, state, ...(code ? [code] : []), actions);
    draw();
    const stop = extensions.watch(draw);
    const shut = openModal(dialog);
    close = () => { stop(); shut(); };
}

function installedCards(words) {
    const { installed: list } = extensions.list();
    const fits = (item) => `${item.name} ${item.about}`.toLowerCase().includes(words);
    return [
        ...list.filter(fits).map((item) => {
            const check = button("update", () => update(item, check));
            return card(item, `from the store${item.version ? ` · v${item.version}` : ""}`, [button("details", () => installedDetails(item)), check, button("remove", () => confirmRemove(item), "danger"), toggle(item)], () => installedDetails(item));
        }),
        ...BUILT_IN.filter(fits).map((item) => card(item, "built in", [button("details", () => installedDetails(item, true)), toggle(item)], () => installedDetails(item, true))),
    ];
}

// ---------- your own scripts ----------

function edit(item = { id: crypto.randomUUID(), name: "", match: "*", js: "", css: "" }) {
    const form = el("form", { className: "modal script" });
    const fields = {
        name: el("input", { className: "input", value: item.name, placeholder: "my script", required: true }),
        match: el("input", { className: "input", value: item.match, placeholder: "* or youtube.com" }),
        js: el("textarea", { value: item.js, spellcheck: false, placeholder: "document.body.style.background = 'pink';" }),
        css: el("textarea", { value: item.css, spellcheck: false, placeholder: "body { font-family: monospace; }" }),
    };
    const labels = { name: "name", match: "runs on", js: "javascript", css: "css" };
    let close;
    form.append(el("h2", { textContent: "your script" }));
    for (const [key, field] of Object.entries(fields)) form.append(el("label", {}, labels[key], field));
    form.append(
        el("p", { className: "hint", textContent: "A script can read anything on the pages it runs on. Only paste code you trust." }),
        el("div", { className: "modal-actions" }, button("cancel", () => close()), el("button", { className: "btn primary", textContent: "save" })),
    );
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const isNew = !extensions.list().custom.some((other) => other.id === item.id);
        const saved = extensions.save({ id: item.id, name: fields.name.value.trim() || "untitled", match: fields.match.value.trim() || "*", js: fields.js.value, css: fields.css.value });
        if (!saved) return toast("there's no room left to store it");
        if (isNew) extensions.toggle(item.id);
        close();
    });
    close = openModal(form);
    fields.name.focus();
}

function ownCards(words) {
    const create = el("button", { className: "card card-new", type: "button", textContent: "+ new script" });
    create.addEventListener("click", () => edit());
    return [create, ...extensions.list().custom.filter((item) => item.name.toLowerCase().includes(words)).map((item) =>
        card({ name: item.name, about: `runs on ${item.match === "*" ? "every site" : item.match}` }, "yours",
            [button("edit", () => edit(item)), button("delete", () => confirmRemove(item), "danger"), toggle(item)]))];
}

// ---------- the page ----------

function render() {
    const store = view === "store";
    sort.hidden = !store;
    sites.hidden = !store;
    search.placeholder = store ? "search the store" : "search your extensions";
    if (store) return loadStore();
    token += 1;
    more.hidden = true;
    const words = search.value.trim().toLowerCase();
    const nodes = view === "installed" ? installedCards(words) : ownCards(words);
    cards.replaceChildren(...nodes);
    say(nodes.length ? "" : "nothing matches that");
}

function tabs(holder, entries, active, pick) {
    for (const [value, label] of entries) {
        const node = el("button", { textContent: label, type: "button" });
        node.dataset.value = value;
        node.setAttribute(holder === sites ? "aria-pressed" : "aria-selected", value === active);
        if (holder !== sites) node.role = "tab";
        node.addEventListener("click", () => {
            for (const other of holder.children) other.setAttribute(holder === sites ? "aria-pressed" : "aria-selected", other === node);
            pick(value);
        });
        holder.append(node);
    }
}

tabs(views, VIEWS.map((name) => [name, name]), view, (value) => {
    view = value;
    write("extensionsView", value);
    search.value = "";
    render();
});
tabs(sites, SITES, site, (value) => { site = value; render(); });
for (const [value, label] of SORTS) sort.append(new Option(label, value));
sort.addEventListener("change", render);
search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(render, view === "store" ? 350 : 0);
});
more.addEventListener("click", () => loadStore({ append: true }));
// the store keeps its place when something is added; only the buttons change
extensions.watch(() => {
    if (view !== "store") return render();
    cards.replaceChildren(...shown.map(storeCard));
});
render();
