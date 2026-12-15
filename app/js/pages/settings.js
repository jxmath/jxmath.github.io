import { bootPage, shell } from "./boot.js";
import { settings, THEMES, SEARCH_ENGINES, DEFAULTS } from "../lib/settings.js";
import { proxy } from "../lib/proxy.js";
import { SOURCES } from "../lib/games.js";
import { CLOAKS, activeCloakType, cloakFor, cloakIconSrc, customCloak } from "../lib/cloaks.js";
import { read, remove, watch, write, writeString } from "../lib/store.js";
import { history } from "../lib/history.js";
import { createBackup, readBackup, restoreBackup } from "../lib/backup.js";
import { confirmDialog, toast } from "../lib/ui.js";
import { icon } from "../lib/icons.js";
import { mockup, readTokens, setTokens } from "../lib/theme.js";
import { openThemeEditor } from "./themeEditor.js";
import { launchBlank, comboOf } from "../shell/cloak.js";

bootPage();

const MAX_CUSTOM_THEMES = 8;

const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
};

function row(title, description, control, { stack = false } = {}) {
    const wrap = el("div", { className: stack ? "row stack" : "row" });
    wrap.append(el("div", {}, el("h4", { textContent: title }), el("p", { textContent: description })));
    if (control) wrap.append(control);
    return wrap;
}

/** A switch for a setting. `on` and `off` are the values stored for each position (booleans by default). */
function toggle(key, on = true, off = false) {
    const node = el("button", { className: "switch", role: "switch" });
    node.setAttribute("aria-label", key);
    const draw = () => node.setAttribute("aria-checked", settings.get(key) === on);
    node.addEventListener("click", () => {
        settings.set(key, settings.get(key) === on ? off : on);
        draw();
    });
    draw();
    return node;
}

function field(label, input) {
    return el("div", {}, el("label", { textContent: label, htmlFor: input.id }), input);
}

const input = (id, props = {}) => el("input", { id, className: "input", autocomplete: "off", spellcheck: false, ...props });
const button = (text, onClick, kind = "") => { const b = el("button", { className: `btn ${kind}`.trim(), textContent: text }); b.addEventListener("click", onClick); return b; };

// ---------- appearance ----------

function appearance() {
    const swatches = el("div", { className: "swatches" });

    // built-in themes (minus deleted ones, with any edits) followed by the ones made here
    function themes() {
        const { customThemes, themeEdits, hiddenThemes } = settings.all();
        return [
            ...THEMES.filter((id) => !hiddenThemes.includes(id)).map((id) => ({ id, name: themeEdits[id]?.name ?? id, tokens: themeEdits[id]?.tokens })),
            ...customThemes.map((custom) => ({ id: `custom:${custom.id}`, name: custom.name, tokens: custom.tokens, custom })),
        ];
    }

    function swatch(theme) {
        const wrap = el("div", { className: "swatch-wrap" });
        const pick = el("button", { className: "swatch", ariaLabel: `${theme.name} theme` });
        pick.dataset.theme = theme.id;
        const preview = mockup();
        if (theme.tokens) setTokens(preview, theme.tokens);
        else preview.dataset.theme = theme.id;
        pick.append(preview, el("span", { className: "label", textContent: theme.name }));
        pick.addEventListener("click", () => settings.set("theme", theme.id));
        wrap.append(pick, swatchTools(theme, preview));
        return wrap;
    }

    function swatchTools(theme, preview) {
        const tools = el("div", { className: "swatch-tools" });
        const tool = (glyph, label, run) => {
            const node = el("button", { ariaLabel: label, title: label, innerHTML: icon(glyph) });
            node.addEventListener("click", run);
            tools.append(node);
        };
        tool("edit", `edit ${theme.name}`, () => {
            const tokens = theme.custom?.tokens ?? readTokens(preview);
            const current = theme.custom ?? { name: theme.name, bg: tokens.bg, accent: tokens.accent, tokens };
            openThemeEditor({ theme: current, onSave: theme.custom ? saveCustom : (edit) => saveEdit(theme.id, edit) });
        });
        if (themes().length > 1) {
            tool("trash", `delete ${theme.name}`, () => confirmDialog({
                title: `delete "${theme.name}"?`,
                message: theme.custom ? "this theme will be removed from this device." : 'you can bring it back with "restore default themes".',
                confirm: "delete",
                danger: true,
                onConfirm: () => deleteTheme(theme),
            }));
        }
        return tools;
    }

    function deleteTheme({ id, custom }) {
        const active = settings.get("theme") === id;
        if (custom) settings.set("customThemes", settings.get("customThemes").filter((theme) => theme.id !== custom.id));
        else settings.set("hiddenThemes", [...settings.get("hiddenThemes"), id]);
        if (active) settings.set("theme", themes()[0].id);
    }

    function saveEdit(id, { name, tokens }) {
        settings.set("themeEdits", { ...settings.get("themeEdits"), [id]: { name, tokens } });
        settings.set("theme", id);
    }

    function saveCustom(theme) {
        const others = settings.get("customThemes").filter((existing) => existing.id !== theme.id);
        settings.set("customThemes", [...others, theme]);
        settings.set("theme", `custom:${theme.id}`);
    }

    const restore = button("restore default themes", () => {
        settings.set("themeEdits", {});
        settings.set("hiddenThemes", []);
    });

    function render() {
        const { theme, customThemes, themeEdits, hiddenThemes } = settings.all();
        const nodes = themes().map(swatch);
        if (customThemes.length < MAX_CUSTOM_THEMES) {
            const create = el("button", { className: "swatch swatch-new", textContent: "+ create theme" });
            create.addEventListener("click", () => openThemeEditor({ onSave: saveCustom }));
            nodes.push(create);
        }
        swatches.replaceChildren(...nodes);
        for (const node of swatches.querySelectorAll(".swatch[data-theme]")) node.classList.toggle("active", node.dataset.theme === theme);
        restore.hidden = !hiddenThemes.length && !Object.keys(themeEdits).length;
    }
    settings.watch(render);
    render();


    return [
        row("theme", "Pick one or make your own. It changes the whole browser right away.", el("div", { className: "stack-body" }, swatches, el("div", {}, restore)), { stack: true }),
        row("particles", "Soft flakes that drift down behind the pages.", toggle("stars")),
        row("custom cursor", "Swap the default pointer for a custom one.", toggle("cursor")),
        row("home message", "The line of text under the title on the home page.", toggle("messages")),
        row("reduce motion", "Turns off twinkling and the search light movement.", toggle("motion", "reduced", "full")),
    ];
}

function preferencesSection() {
    const engine = el("select", { className: "input select" });
    engine.setAttribute("aria-label", "search engine");
    for (const [id, { name }] of Object.entries(SEARCH_ENGINES)) engine.append(new Option(name.toLowerCase(), id));
    engine.value = settings.get("searchEngine");
    engine.addEventListener("change", () => settings.set("searchEngine", engine.value));
    return [
        row("search engine", "Used when you type something that isn't a web address.", engine),
        row("search suggestions", "Suggestions under the address bar and home search as you type.", toggle("suggestions")),
        row("prevent closing", "Asks you to confirm before this tab can be closed.", toggle("antiClose")),
        row("auto-launch", "On your first click, opens the cloak in a new tab and sends this one to your panic link. Needs popups allowed.", toggle("autoBlank")),
        row("game names", "Show the name when you hover over a cover.", toggle("overlay")),
        row("detection noise", "Lays a noise layer over game screens to dodge AI-based detection. Results vary.", toggle("noise")),
    ];
}

// ---------- save backup ----------

async function downloadBackup() {
    try {
        const url = URL.createObjectURL(await createBackup());
        el("a", { href: url, download: `jxmath-save-${new Date().toLocaleDateString("en-CA")}.jxsave` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        toast("data exported");
    } catch (error) {
        console.error(error);
        toast("couldn't export your data");
    }
}

async function chooseBackup(file) {
    let data;
    try { data = await readBackup(file); } catch (error) { return toast(error.message); }
    confirmDialog({
        title: "import this file?",
        message: "it replaces what you have now with what is in the file. your other tabs will close, and imported scripts stay off until you turn them on.",
        confirm: "import",
        danger: true,
        onConfirm: async () => {
            // a running game would write its old save back over the restored one
            const tabs = window.parent.jx?.tabs;
            tabs?.closeOthers(tabs.active);
            try {
                await restoreBackup(data);
                window.parent.location.reload();
            } catch (error) {
                console.error(error);
                toast(`import failed: ${error.message}`);
            }
        },
    });
}

function backupRow() {
    const picker = el("input", { type: "file", accept: ".jxsave", hidden: true });
    picker.addEventListener("change", () => {
        if (picker.files[0]) chooseBackup(picker.files[0]);
        picker.value = "";
    });
    return row("import and export data", "Game saves, settings, history, bookmarks, lists and scripts in one file. Keep it somewhere safe, like Drive. Site logins aren't included.",
        el("div", { className: "actions" }, button("export data", downloadBackup, "primary"), button("import data", () => picker.click()), picker));
}

// ---------- privacy ----------

function historyToggle() {
    const node = toggle("saveHistory");
    node.setAttribute("aria-label", "save history");
    node.addEventListener("click", () => {
        if (settings.get("saveHistory")) return;
        remove("session");
        remove("gameRecent");
        remove("musicRecent");
        remove("musicSearches");
        if (!history.list().length) return;
        confirmDialog({
            title: "clear what's already saved?",
            message: `history is off now. you still have ${history.list().length} pages saved from before.`,
            confirm: "clear them",
            danger: true,
            onConfirm: () => history.clear(),
        });
    });
    return node;
}

function privacySection() {
    return [
        row("save history", "Off means nothing new is written down: no history, reopened tabs, recently played games or songs. Sites can still keep their own cookies.", historyToggle()),
        row("restore tabs", "Reopen your tabs the next time you start. Needs history to be on.", toggle("restoreTabs")),
        row("clear browsing history", "Removes every page from history on this device.", button("clear history", () => { history.clear(); toast("history cleared"); }, "danger")),
        row("reset all settings", "Puts every setting back to its default.", button("reset settings", () => { write("settings", DEFAULTS); location.reload(); }, "danger")),
        backupRow(),
    ];
}

// ---------- cloak ----------

function cloakSection() {
    const preview = el("div", { className: "preview-tab" });
    const previewIcon = el("img", { alt: "" });
    const previewTitle = el("span");
    preview.append(previewIcon, previewTitle);
    const chips = el("div", { className: "chips" });
    const search = input("cloak-search", { placeholder: "search presets" });

    const paint = () => {
        const type = activeCloakType();
        const cloak = cloakFor(type);
        previewTitle.textContent = cloak.title;
        previewIcon.hidden = !cloak.icon;
        previewIcon.src = cloakIconSrc(cloak.icon);
        [...chips.children].forEach((chip) => chip.classList?.toggle("active", chip.dataset.type === type));
    };
    const buildChips = () => {
        const query = search.value.trim().toLowerCase();
        const nodes = Object.entries(CLOAKS)
            .filter(([, cloak]) => !query || cloak.label.toLowerCase().includes(query) || cloak.title.toLowerCase().includes(query))
            .map(([type, cloak]) => {
                const chip = el("button", { className: "chip" });
                chip.dataset.type = type;
                if (cloak.icon) chip.append(el("img", { src: cloakIconSrc(cloak.icon), alt: "", loading: "lazy" }));
                chip.append(el("span", { textContent: cloak.label }));
                chip.addEventListener("click", () => { writeString("tabCloak", type); paint(); });
                return chip;
            });
        chips.replaceChildren(...(nodes.length ? nodes : [el("p", { textContent: "no presets match that" })]));
        paint();
    };
    search.addEventListener("input", buildChips);

    const saved = customCloak();
    const title = input("custom-title", { placeholder: "Period 3 notes", value: saved.title });
    const iconInput = input("custom-icon", { placeholder: "https://... or upload one", value: saved.icon.startsWith("data:") ? "" : saved.icon });
    const file = el("input", { type: "file", accept: "image/*", hidden: true });
    let uploaded = saved.icon.startsWith("data:") ? saved.icon : "";
    file.addEventListener("change", async () => {
        const [image] = file.files;
        if (!image) return;
        uploaded = await new Promise((resolve) => {
            const url = URL.createObjectURL(image);
            const picture = new Image();
            picture.onload = () => {
                const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
                canvas.getContext("2d").drawImage(picture, 0, 0, 64, 64);
                URL.revokeObjectURL(url);
                resolve(canvas.toDataURL("image/png"));
            };
            picture.onerror = () => resolve("");
            picture.src = url;
        });
        iconInput.value = "";
        iconInput.placeholder = uploaded ? `using ${image.name}` : "couldn't read that image";
    });
    const customFields = el("div", { className: "fields" }, field("custom title", title), field("custom icon (image link)", iconInput),
        el("div", { className: "actions" }, button("upload icon", () => file.click()), file,
            button("apply custom", () => {
                write("customCloak", { title: title.value.trim() || "Untitled", icon: iconInput.value.trim() || uploaded });
                writeString("tabCloak", "custom");
                paint();
            }, "primary")));

    const panicKey = input("panic-key", { className: "input key-input", placeholder: "click, then press a key combo", readOnly: true, value: settings.get("panicKey") });
    panicKey.addEventListener("focus", () => { panicKey.classList.add("listening"); panicKey.value = ""; });
    panicKey.addEventListener("blur", () => { panicKey.classList.remove("listening"); panicKey.value = settings.get("panicKey"); panicKey.placeholder = "click, then press a key combo"; });
    panicKey.addEventListener("keydown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (/^(Control|Alt|Shift|Meta)$/.test(event.key)) return;
        const safe = event.ctrlKey || event.altKey || event.metaKey || /^F\d{1,2}$/.test(event.code) || event.code === "Backquote" || event.code === "Escape";
        if (!safe) { panicKey.value = ""; panicKey.placeholder = "add ctrl or alt, or use an F-key"; return; }
        settings.set("panicKey", comboOf(event));
        panicKey.blur();
    });
    const panicUrl = input("panic-url", { placeholder: DEFAULTS.panicUrl, value: settings.get("panicUrl") });
    const panicFields = el("div", { className: "fields" }, field("shortcut", panicKey), field("go to", panicUrl),
        el("div", { className: "actions" }, button("clear key", () => { settings.set("panicKey", ""); panicKey.value = ""; }),
            button("save link", () => {
                const text = panicUrl.value.trim();
                const url = !text ? DEFAULTS.panicUrl : /^https?:\/\//i.test(text) ? text : `https://${text}`;
                settings.set("panicUrl", url);
                panicUrl.value = url;
                toast("panic link saved");
            }, "primary")));

    buildChips();
    return [
        row("tab cloak", "Change the title and icon of this browser tab. Pick a preset or make your own.", el("div", { className: "stack-body" }, preview, search, chips, customFields), { stack: true }),
        row("about:blank cloak", "Opens JXMath inside a blank tab so the address stays hidden. The new tab uses your cloak.", button("open cloak", launchBlank, "primary")),
        row("panic key", "A shortcut that jumps this tab to another page instantly. Use ctrl or alt, or an F-key.", panicFields, { stack: true }),
    ];
}

// ---------- proxy and games ----------

// Walks the same path a page load takes and says which step fails on this network.
function connectionCheck(servers) {
    const log = el("ul", { className: "check", role: "status" });
    const step = (text) => {
        const line = el("li", { textContent: text, className: "busy" });
        log.append(line);
        return (ok, result) => { line.className = ok ? "ok" : "bad"; line.textContent = result; };
    };
    const run = button("run check", async () => {
        run.disabled = true;
        log.replaceChildren();
        try {
            let done = step("checking the service worker...");
            if (!navigator.serviceWorker) return done(false, "this browser has no service workers here (private windows and some school profiles turn them off). the proxy can't run without them.");
            done(true, "service workers work");

            done = step("trying each server...");
            const results = await Promise.all(servers.list().map((url) => servers.probe(url)));
            const up = results.filter((result) => result.ok).length;
            if (!up) return done(false, "this network blocks every server in the list. school filters usually block by address, so add a wisp server of your own below.");
            done(true, `${up} of ${results.length} servers answer`);

            done = step("loading a test page through the proxy...");
            try {
                await Promise.race([
                    proxy.fetchText("https://example.com/"),
                    new Promise((_, reject) => setTimeout(() => reject(new Error("it took too long")), 20_000)),
                ]);
                done(true, "the proxy works on this network");
            } catch (error) {
                done(false, `a server answers but pages don't load through it (${error.message}). add a different server or try another network.`);
            }
        } finally {
            run.disabled = false;
        }
    }, "primary");
    return el("div", { className: "stack-body" }, log, el("div", {}, run));
}

function proxySection() {
    const servers = proxy.servers;
    const list = el("ul", { className: "servers" });
    const address = input("server-address", { placeholder: "wss://your-server.example/" });

    function render() {
        const current = servers.current();
        list.replaceChildren(...servers.list().map((url) => {
            const result = servers.status.get(url);
            const note = url === current ? "in use" : result?.ok ? `${result.ms}ms` : result?.error ?? "";
            const remove = el("button", { className: "server-remove", ariaLabel: `remove ${url}`, innerHTML: icon("close") });
            remove.addEventListener("click", () => servers.setList(servers.list().filter((other) => other !== url)));
            return el("li", { className: "server" },
                el("span", { className: `dot ${result ? (result.ok ? "up" : "down") : ""}` }),
                el("span", { className: "server-url", textContent: url }),
                el("span", { className: "hint", textContent: note }),
                remove);
        }));
    }
    window.addEventListener("pagehide", servers.subscribe(render));
    render();

    const add = () => {
        const url = address.value.trim();
        if (!/^wss?:\/\/\S+$/i.test(url)) return toast("enter a server address starting with wss://");
        if (!servers.list().includes(url)) servers.setList([...servers.list(), url]);
        address.value = "";
        servers.probe(url);
    };
    address.addEventListener("keydown", (event) => { if (event.key === "Enter") add(); });

    const controls = el("div", { className: "actions" },
        button("add server", add, "primary"),
        button("test all", () => Promise.all(servers.list().map((url) => servers.probe(url)))),
        button("use defaults", () => { servers.setList([]); toast("default servers restored"); }));

    const blocked = () => `${read("adsBlocked", 0).toLocaleString("en-US")} ads and trackers blocked so far.`;
    const adRow = row("block ads and trackers", `Faster pages, less junk. ${blocked()} Turn it off if a site or game breaks.`, toggle("blockAds"));
    window.addEventListener("pagehide", watch("adsBlocked", () => {
        adRow.querySelector("p").textContent = `Faster pages, less junk. ${blocked()} Turn it off if a site or game breaks.`;
    }));

    return [
        row("not loading?", "Checks what your network is blocking and tells you what to do about it.", connectionCheck(servers), { stack: true }),
        row("proxy servers", "JXMath uses the fastest server that answers and moves to the next one if it drops. Changes apply the next time you start.", el("div", { className: "stack-body" }, list, el("div", { className: "fields" }, field("add a wisp server", address), controls)), { stack: true }),
        adRow,
        row("adult sites", "Always blocked through the proxy, and search engines are kept on safe results.", el("span", { className: "hint", textContent: "always on" })),
    ];
}

// ---------- credits ----------

function creditsSection() {
    const support = [
        { label: "oneko", note: "cat sprite", href: "https://github.com/adryd325/oneko.js" },
        { label: "hagezi", note: "ad and adult-site blocklists", href: "https://github.com/hagezi/dns-blocklists" },
        { label: "widgetbot", note: "chat embed", href: "https://widgetbot.io/" },
        { label: "internet archive", note: "movies", href: "https://archive.org/" },
        { label: "tvmaze", note: "show info", href: "https://www.tvmaze.com/" },
        { label: "anilist", note: "anime info", href: "https://anilist.co/" },
        { label: "audius", note: "music", href: "https://audius.co/" },
        { label: "lrclib", note: "lyrics", href: "https://lrclib.net/" },
        { label: "mercury workshop", note: "scramjet and epoxy proxy", href: "https://github.com/mercuryworkshop/" },
    ];
    const entries = [...SOURCES.map((s) => ({ label: s.key, note: "game source", href: s.href })), ...support];
    const list = el("div", { className: "credits" }, ...entries.map((entry) => {
        const link = el("a", { href: entry.href, target: "_blank", rel: "noopener noreferrer" }, el("h4", { textContent: entry.label }), el("p", { textContent: entry.note }));
        return link;
    }));
    const owner = el("p", { className: "hint" }, "Developed by taz (");
    owner.append(el("a", { href: "https://github.com/jaxsonbunch", target: "_blank", rel: "noopener noreferrer", textContent: "github.com/jaxsonbunch" }), ")");
    return [el("div", { className: "row stack" }, el("h4", { textContent: "built with" }), el("p", { textContent: "The projects and services this runs on." }), list, owner)];
}

const SECTIONS = [
    ["preferences", preferencesSection, "sliders"], ["appearance", appearance, "roller"], ["tab identity", cloakSection, "mask"],
    ["privacy", privacySection, "lock"], ["advanced", proxySection, "browser"], ["credits", creditsSection, "copyright", "more"],
];
// links and habits from the old section names
const ALIASES = { looks: "appearance", browser: "preferences", cloak: "tab identity", proxy: "advanced" };

const nav = document.getElementById("side");
const holder = document.getElementById("sections");
const query = document.getElementById("find");
const none = document.getElementById("none");
const sections = new Map();
let open = "";

function show(id) {
    open = id;
    query.value = "";
    filter();
    for (const [name, node] of sections) {
        const on = name === id;
        node.hidden = !on;
        if (on) { node.classList.remove("enter"); void node.offsetWidth; node.classList.add("enter"); }
    }
    for (const link of nav.querySelectorAll("[role=tab]")) link.setAttribute("aria-selected", link.dataset.id === id);
    window.history.replaceState(null, "", `#${encodeURIComponent(id)}`);
}

// Typing looks through every section at once.
function filter() {
    const words = query.value.trim().toLowerCase();
    holder.classList.toggle("finding", Boolean(words));
    let found = 0;
    for (const [name, section] of sections) {
        let inSection = 0;
        for (const item of section.querySelectorAll(".row")) {
            const text = `${name} ${item.querySelector("h4").textContent} ${item.querySelector("p").textContent}`.toLowerCase();
            item.hidden = Boolean(words) && !text.includes(words);
            if (!item.hidden) inSection += 1;
        }
        section.hidden = words ? !inSection : name !== open;
        found += inSection;
    }
    none.hidden = !words || found > 0;
}

function navButton(label, glyph, run) {
    const link = el("button", { className: "tab-link", type: "button", innerHTML: icon(glyph) });
    link.append(el("span", { textContent: label }));
    link.addEventListener("click", run);
    return link;
}

const more = [el("hr"), el("p", { className: "nav-title", textContent: "more" })];
nav.append(el("p", { className: "nav-title", textContent: "settings" }));
for (const [name, build, glyph, group] of SECTIONS) {
    const section = el("section", { id: name.replace(" ", "-"), hidden: true });
    section.append(el("h2", { textContent: name }), el("div", { className: "grid" }, ...build()));
    sections.set(name, section);
    holder.append(section);
    const link = navButton(name, glyph, () => show(name));
    link.role = "tab";
    link.dataset.id = name;
    if (group) more.push(link);
    else nav.append(link);
}
nav.append(...more, navButton("extensions", "puzzle", () => shell.navigate("jxmath://extensions", { from: window })));
query.addEventListener("input", filter);
const hash = decodeURIComponent(location.hash.slice(1));
const wanted = ALIASES[hash] ?? hash;
show(sections.has(wanted) ? wanted : "preferences");
