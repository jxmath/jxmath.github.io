// Tabbed proxy browser: one proxied iframe per tab, a shared toolbar, and an options menu.
const tabbar = document.getElementById("tabbar");
const newTabButton = document.getElementById("new-tab");
const viewport = document.getElementById("viewport");
const address = document.getElementById("address");
const menu = document.getElementById("menu");
const start = document.getElementById("start");
const startText = document.getElementById("start-text");

const POLL_MS = 600;
const ICON_DELAY_MS = 1200;
const GLOBE = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.500 0 18M12 3c-3 3.500-3 14.500 0 18"/></svg>');
const CLOSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

const tabs = [];
const iconCache = new Map();
let active = null;
let nextId = 1;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toUrl(value) {
    const query = value.trim();
    if (/^https?:\/\//i.test(query)) return query;
    if (/^[^\s]+\.[^\s]+$/.test(query)) return `https://${query}`;
    return `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
}

const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ""; } };
const originOf = (url) => { try { return new URL(url).origin; } catch { return ""; } };

// The iframe lives under a proxy prefix; the real address is the encoded last path segment.
function realUrl(tab) {
    try {
        const match = tab.iframe.contentWindow.location.pathname.match(/^\/~\/sj\/[^/]+\/[^/]+\/(.+)$/);
        return match ? decodeURIComponent(match[1]) : "";
    } catch {
        return "";
    }
}

function render(tab) {
    tab.icon ??= GLOBE;
    const icon = tab.el.querySelector(".tab-icon");
    if (icon.src !== tab.icon) icon.src = tab.icon;
    tab.el.querySelector(".tab-title").textContent = tab.title || hostOf(tab.url) || "new tab";
    if (tab === active && document.activeElement !== address) address.value = tab.url;
}

function updateLoader() {
    if (active?.loading) window.loader.show(viewport);
    else window.loader.hide(viewport);
}

function activate(tab) {
    active = tab;
    tabs.forEach((other) => {
        other.el.classList.toggle("active", other === tab);
        other.iframe.classList.toggle("active", other === tab);
    });
    start.hidden = Boolean(tab.url) || (tab.home && !tab.error);
    updateLoader();
    startText.textContent = tab.error || "search the web or enter a url";
    address.value = tab.url;
    render(tab);
}

async function navigate(tab, value) {
    const url = toUrl(value);
    tab.url = url;
    tab.title = hostOf(url);
    tab.error = "";
    tab.iconOrigin = "";
    tab.home = false;
    tab.loading = true;
    activate(tab);
    try {
        tab.frame ??= await window.proxy.createFrame(tab.iframe);
        tab.frame.go(url);
    } catch (error) {
        console.error(error);
        tab.url = "";
        tab.loading = false;
        tab.error = "the proxy couldn't start. check the proxy server in settings.";
        activate(tab);
    }
}

function openTab(value = "") {
    const iframe = document.createElement("iframe");
    iframe.allow = "fullscreen; autoplay; clipboard-read; clipboard-write";
    iframe.allowFullscreen = true;
    viewport.append(iframe);

    const el = document.createElement("div");
    el.className = "browser-tab";
    el.innerHTML = `<img class="tab-icon" alt=""><span class="tab-title"></span><button class="tab-close" aria-label="close tab">${CLOSE_ICON}</button>`;
    tabbar.insertBefore(el, newTabButton);

    const tab = { id: nextId++, iframe, el, frame: null, url: "", title: "", icon: GLOBE, iconOrigin: "", error: "", home: false, loading: false };
    tabs.push(tab);
    el.addEventListener("click", () => activate(tab));
    el.querySelector(".tab-close").addEventListener("click", (event) => {
        event.stopPropagation();
        closeTab(tab);
    });

    iframe.addEventListener("load", () => {
        tab.loading = false;
        updateLoader();
    });

    activate(tab);
    if (value) navigate(tab, value);
    else showHome(tab);
}

// A new tab shows the site's own home page, in embed mode so it hands searches back to this tab.
function showHome(tab) {
    tab.home = true;
    tab.url = "";
    tab.title = "home";
    tab.icon = GLOBE;
    tab.loading = true;
    tab.iframe.src = `index.html?embed=1`;
    activate(tab);
    address.focus();
}

function closeTab(tab) {
    const index = tabs.indexOf(tab);
    tabs.splice(index, 1);
    tab.el.remove();
    tab.iframe.remove();
    if (!tabs.length) return openTab();
    if (tab === active) activate(tabs[Math.max(0, index - 1)]);
}

// ---------- favicons ----------

function pageIconUrl(tab) {
    try {
        const link = tab.iframe.contentDocument.querySelector('link[rel~="icon"], link[rel="shortcut icon"]');
        const href = link?.getAttribute("href");
        return href ? new URL(href, tab.url).href : "";
    } catch {
        return "";
    }
}

async function loadIcon(tab) {
    const origin = originOf(tab.url);
    if (!origin) return;
    if (iconCache.has(origin)) {
        tab.icon = iconCache.get(origin);
        return;
    }
    await sleep(ICON_DELAY_MS);
    const candidates = [
        pageIconUrl(tab),
        `${origin}/favicon.ico`,
        `https://www.google.com/s2/favicons?domain=${hostOf(tab.url)}&sz=64`,
    ].filter(Boolean);

    for (const candidate of candidates) {
        try {
            const icon = await window.proxy.fetchImage(candidate);
            iconCache.set(origin, icon);
            if (originOf(tab.url) === origin) tab.icon = icon;
            return;
        } catch { /* try the next source */ }
    }
}

// ---------- keeping tabs in sync with what the page is doing ----------

function sync(tab) {
    if (tab.home) return render(tab);
    const current = realUrl(tab);
    if (current && current !== tab.url) {
        tab.url = current;
        tab.iconOrigin = "";
    }
    try {
        const title = tab.iframe.contentDocument?.title;
        if (title && title !== tab.title) tab.title = title;
    } catch { /* cross-document access not ready */ }

    const origin = originOf(tab.url);
    if (origin && tab.iconOrigin !== origin) {
        tab.iconOrigin = origin;
        tab.icon = iconCache.get(origin) ?? GLOBE;
        loadIcon(tab);
    }
    render(tab);
}

setInterval(() => tabs.forEach(sync), POLL_MS);

// ---------- toolbar + menu ----------

address.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && address.value.trim() && active) {
        navigate(active, address.value);
        address.blur();
    }
});

function withLoading(action) {
    if (!active?.frame) return;
    active.loading = true;
    updateLoader();
    action(active.frame);
}

document.getElementById("back").addEventListener("click", () => withLoading((frame) => frame.back()));
document.getElementById("forward").addEventListener("click", () => withLoading((frame) => frame.forward()));
document.getElementById("reload").addEventListener("click", () => withLoading((frame) => frame.reload()));
document.getElementById("home").addEventListener("click", () => { window.location.href = "index.html"; });
newTabButton.addEventListener("click", () => openTab());

function openInAboutBlank(tab) {
    if (!tab.iframe.src) return;
    const win = window.open("about:blank", "_blank");
    if (!win) return;
    const view = win.document.createElement("iframe");
    view.src = tab.iframe.src;
    view.allow = "fullscreen; autoplay; gamepad";
    view.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;background:#000";
    win.document.body.style.cssText = "margin:0;overflow:hidden;background:#000";
    win.document.body.append(view);
}

const ACTIONS = {
    fullscreen: () => viewport.requestFullscreen?.(),
    blank: (tab) => openInAboutBlank(tab),
    copy: (tab) => tab.url && navigator.clipboard?.writeText(tab.url),
};

document.getElementById("more").addEventListener("click", (event) => {
    event.stopPropagation();
    menu.hidden = !menu.hidden;
});

menu.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action && active) ACTIONS[action](active);
    menu.hidden = true;
});

document.addEventListener("click", (event) => { if (!menu.contains(event.target)) menu.hidden = true; });
document.addEventListener("keydown", (event) => { if (event.key === "Escape") menu.hidden = true; });

window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin || event.data?.type !== "navigate") return;
    const tab = tabs.find((candidate) => candidate.iframe.contentWindow === event.source);
    if (tab && typeof event.data.value === "string") navigate(tab, event.data.value);
});

openTab(new URLSearchParams(window.location.search).get("q") ?? "");
