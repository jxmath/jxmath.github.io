// The extension store: userscripts from Greasy Fork's public API, and what's needed to run them.
// A script runs inside the proxied page and is rewritten like the page's own code, so it can't reach JXMath's data.
import { getJson, getText } from "./net.js";

const API = "https://api.greasyfork.org/en";
export const PAGE_SIZE = 100;
export const MAX_CODE = 1_000_000; // browser storage is small; anything bigger than this would crowd out everything else

const listing = (script) => ({
    sid: script.id,
    name: script.name,
    about: script.description ?? "",
    author: script.users?.map((user) => user.name).join(", ") ?? "",
    installs: script.total_installs ?? 0,
    daily: script.daily_installs ?? 0,
    good: script.good_ratings ?? 0,
    bad: script.bad_ratings ?? 0,
    version: script.version ?? "",
    updated: script.code_updated_at ?? "",
    license: script.license ?? "",
    size: script.code_size ?? 0,
    page: script.url,
    codeUrl: script.code_url,
});

/** One page of the store. `site` narrows it to scripts written for that domain. */
export async function browse({ query = "", site = "", sort = "daily_installs", page = 1 } = {}) {
    const path = site ? `scripts/by-site/${encodeURIComponent(site)}.json` : "scripts.json";
    const params = new URLSearchParams({ sort, page: String(page), filter_locale: "1" });
    if (query) params.set("q", query);
    const list = await getJson(`${API}/${path}?${params}`);
    return list.filter((script) => !script.deleted && script.code_url).map(listing);
}

export const lookup = async (sid) => listing(await getJson(`${API}/scripts/${encodeURIComponent(sid)}.json`));

/** The `// ==UserScript==` block, as { key: [values] }. */
export function metadata(code) {
    const block = code.match(/\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/)?.[1] ?? "";
    const meta = {};
    for (const [, key, value] of block.matchAll(/^\s*\/\/\s*@([\w:-]+)[ \t]*(.*?)\s*$/gm)) (meta[key] ??= []).push(value);
    return meta;
}

// Things a userscript manager can offer that a web page can't.
const UNSUPPORTED = /^(GM[._](cookie|download|getTab|saveTab|webRequest|getResource\w*)|window\.(close|focus))/i;

export const unsupported = (meta) => [...new Set([...(meta.grant ?? []).filter((grant) => UNSUPPORTED.test(grant)), ...(meta.resource ? ["@resource"] : [])])];

/** Downloads a script and the libraries it requires, ready to store. */
export async function download(script) {
    const code = await getText(script.codeUrl);
    const meta = metadata(code);
    const requires = await Promise.all((meta.require ?? []).filter((url) => /^https?:\/\//i.test(url)).map((url) => getText(url)));
    if (code.length + requires.reduce((sum, text) => sum + text.length, 0) > MAX_CODE) throw new Error("that script is too big to store here");
    return {
        id: `gf:${script.sid}`, sid: script.sid, name: script.name, about: script.about, author: script.author,
        version: script.version, updated: script.updated, page: script.page, codeUrl: script.codeUrl,
        match: [...(meta.match ?? []), ...(meta.include ?? [])], exclude: [...(meta.exclude ?? []), ...(meta["exclude-match"] ?? [])],
        code, requires,
    };
}

const escape = (text) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

// @match patterns, @include globs and /regular expressions/
function toRegExp(pattern) {
    if (pattern.length > 2 && pattern.startsWith("/") && pattern.endsWith("/")) return new RegExp(pattern.slice(1, -1), "i");
    const parts = pattern.match(/^(\*|https?):\/\/([^/]*)(\/.*)?$/);
    if (!parts) return new RegExp(`^${pattern.split("*").map(escape).join(".*")}$`, "i");
    const [, scheme, host, path = "/*"] = parts;
    const domain = host === "*" ? "[^/]+" : host.startsWith("*.") ? `([^/]+\\.)?${escape(host.slice(2))}` : host.split("*").map(escape).join("[^/]*");
    return new RegExp(`^${scheme === "*" ? "https?" : scheme}://${domain}(:\\d+)?${path.split("*").map(escape).join(".*")}$`, "i");
}

const hit = (patterns, url) => patterns.some((pattern) => {
    try { return pattern === "<all_urls>" || toRegExp(pattern).test(url); } catch { return false; }
});

export function runsOn(item, url) {
    const address = url.split("#")[0];
    return (!item.match.length || hit(item.match, address)) && !hit(item.exclude, address);
}

// The GM_ functions, written out inside the page. Nothing from the browser around the page is handed in.
const SHIM = `
const key = (name) => "__gm:" + info.script.id + ":" + name;
const GM_info = info;
const unsafeWindow = window;
const GM_getValue = (name, fallback) => { try { const raw = localStorage.getItem(key(name)); return raw === null ? fallback : JSON.parse(raw); } catch { return fallback; } };
const GM_setValue = (name, value) => { try { localStorage.setItem(key(name), JSON.stringify(value)); } catch {} };
const GM_deleteValue = (name) => localStorage.removeItem(key(name));
const GM_listValues = () => Object.keys(localStorage).filter((name) => name.startsWith(key(""))).map((name) => name.slice(key("").length));
const GM_addElement = (parent, tag, props) => {
    if (typeof parent === "string") [parent, tag, props] = [document.head || document.documentElement, parent, tag];
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props || {})) name === "textContent" ? (node.textContent = value) : node.setAttribute(name, value);
    return parent.appendChild(node);
};
const GM_addStyle = (css) => GM_addElement("style", { textContent: css });
const GM_openInTab = (url) => window.open(url, "_blank");
const GM_setClipboard = (text) => { navigator.clipboard?.writeText(String(text)).catch(() => {}); };
const GM_log = (...args) => console.log(...args);
const GM_notification = (details) => console.log(typeof details === "string" ? details : details.text);
const GM_registerMenuCommand = () => 0;
const GM_unregisterMenuCommand = () => {};
const GM_addValueChangeListener = () => 0;
const GM_removeValueChangeListener = () => {};
const GM_xmlhttpRequest = (details) => {
    const control = new AbortController();
    const timer = details.timeout ? setTimeout(() => control.abort("timeout"), details.timeout) : 0;
    const done = fetch(details.url, { method: details.method || "GET", headers: details.headers, body: details.data, signal: control.signal }).then(async (response) => {
        const type = details.responseType;
        const body = type === "blob" ? await response.blob() : type === "arraybuffer" ? await response.arrayBuffer() : await response.text();
        const result = {
            readyState: 4, status: response.status, statusText: response.statusText, finalUrl: response.url,
            responseHeaders: [...response.headers].map((pair) => pair.join(": ")).join("\\r\\n"),
            response: type === "json" ? JSON.parse(body) : body,
            responseText: typeof body === "string" ? body : "",
            context: details.context,
        };
        details.onload?.(result);
        details.onloadend?.(result);
        return result;
    });
    done.catch((error) => {
        const report = control.signal.reason === "timeout" ? details.ontimeout : control.signal.aborted ? details.onabort : details.onerror;
        report?.({ error: String(error), context: details.context });
    }).finally(() => clearTimeout(timer));
    return { abort: () => control.abort(), then: done.then.bind(done) };
};
const GM = {
    info,
    getValue: async (name, fallback) => GM_getValue(name, fallback),
    setValue: async (name, value) => GM_setValue(name, value),
    deleteValue: async (name) => GM_deleteValue(name),
    listValues: async () => GM_listValues(),
    addStyle: async (css) => GM_addStyle(css),
    openInTab: GM_openInTab, setClipboard: GM_setClipboard, notification: GM_notification,
    registerMenuCommand: GM_registerMenuCommand, addElement: GM_addElement,
    xmlHttpRequest: GM_xmlhttpRequest,
};
`;

/** The code to put in the page for an installed script. */
export function wrap(item) {
    const info = { scriptHandler: "jxmath", version: "1", script: { id: item.id, name: item.name, version: item.version, description: item.about } };
    return `((info) => {${SHIM}\n${item.requires.join("\n;\n")}\n;\n${item.code}\n})(${JSON.stringify(info)});`;
}
