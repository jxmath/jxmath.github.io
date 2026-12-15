// Static proxy runtime: Scramjet controller + service worker, tunnelled over a Wisp server.
// The shell owns the single instance; pages running inside it reuse that one connection.
import { createBlocklist } from "./blocklist.js";
import { settings } from "./settings.js";
import { read, write } from "./store.js";
import { createTransport } from "./transport/index.js";
import { createServerPool } from "./wisp.js";

const MAX_REDIRECTS = 5;
const PREFETCH_COOLDOWN_MS = 60_000;
const START_TIMEOUT_MS = 20_000;

function withDeadline(promise, ms) {
    let timer;
    const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("the engine didn't start")), ms); });
    return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

function create() {
    const state = { status: "idle", error: "", scope: "" };
    const servers = createServerPool();
    const prefetched = new Map(); // origin -> time of last prefetch
    const blocklist = createBlocklist();
    let unsaved = 0;
    let saveTimer = 0;
    const onAdBlocked = () => {
        unsaved += 1;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { write("adsBlocked", read("adsBlocked", 0) + unsaved); unsaved = 0; }, 1000);
    };
    let controllerPromise;

    // async=false makes injected scripts download in parallel but still run in the order they were added
    const loadScript = (src) => new Promise((resolve, reject) => {
        const script = Object.assign(document.createElement("script"), { src, async: false, onload: resolve, onerror: reject });
        document.head.append(script);
    });

    const registerWorker = async () => {
        const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        return { registration, ready: await navigator.serviceWorker.ready };
    };

    async function createController() {
        state.status = "starting";
        try {
            if (!("serviceWorker" in navigator)) throw new Error("service workers are not available in this browser");
            const wisp = servers.select(); // probe servers while the engine loads
            blocklist.start();
            const [{ registration, ready }, , { default: EpoxyTransport }] = await withDeadline(Promise.all([
                registerWorker(),
                Promise.all(["/scramjet/scramjet.js", "/controller/controller.api.js"].map(loadScript)),
                import("/epoxy/index.mjs"),
            ]), START_TIMEOUT_MS);
            state.scope = registration.scope;
            const controller = new $scramjetController.Controller({
                serviceworker: registration.active ?? ready.active,
                transport: new (createTransport(EpoxyTransport, servers, {
                    speed: true,
                    filter: { blocklist, onAdBlocked, adsEnabled: () => settings.get("blockAds") },
                }))({ wisp: await wisp }),
            });
            // a new deploy swaps the worker underneath us: hand the new one a fresh connection
            navigator.serviceWorker.addEventListener("controllerchange", () => {
                const worker = navigator.serviceWorker.controller;
                if (!worker) return;
                controller.serviceWorkerController = worker;
                controller.setupMessagePort();
            });
            let timer;
            await Promise.race([
                controller.wait(),
                new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("the engine didn't start")), START_TIMEOUT_MS); }),
            ]).finally(() => clearTimeout(timer));
            state.status = "ready";
            return controller;
        } catch (error) {
            state.status = "error";
            state.error = String(error?.message ?? error);
            controllerPromise = undefined;
            throw error;
        }
    }

    const getController = () => (controllerPromise ??= createController());

    // The controller only connects the transport once a proxied page asks for something, so a fetch made
    // before that (an icon, a game list, the connection check) has to connect it first.
    let connecting = null;
    const connect = (transport) => (transport.ready ? null : (connecting ??= transport.init().finally(() => { connecting = null; })));

    // The transport hands redirects back untouched, so follow them here.
    async function request(url) {
        const controller = await getController();
        await connect(controller.transport);
        let target = new URL(url);
        for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
            const response = await controller.transport.request(target, "GET", null, [], undefined);
            const location = response.headers.find(([name]) => name.toLowerCase() === "location")?.[1];
            if (response.status >= 300 && response.status < 400 && location) {
                target = new URL(location, target);
                continue;
            }
            return response;
        }
        throw new Error(`too many redirects: ${url}`);
    }

    return {
        state,
        servers,

        /** Starts the engine in the background so the first page, icon or game list doesn't wait for it. */
        warm: () => getController().catch(() => {}),

        /** Creates a proxied frame bound to `iframe`; call .go(url), .back(), .forward(), .reload() on it. */
        async createFrame(iframe) {
            return (await getController()).createFrame(iframe);
        },

        /** Fetches any file through the proxy as a Blob (used when a direct request is blocked). */
        async fetchBlob(url) {
            const response = await request(url);
            if (response.status >= 400) throw new Error(`${url} responded ${response.status}`);
            const type = response.headers.find(([name]) => name.toLowerCase() === "content-type")?.[1] ?? "";
            return new Blob([await new Response(response.body).arrayBuffer()], { type });
        },

        /** Fetches text through the proxy transport, which isn't subject to the browser's CORS rules. */
        async fetchText(url) {
            const response = await request(url);
            if (response.status >= 400) throw new Error(`${url} responded ${response.status}`);
            return new Response(response.body).text();
        },

        /** Fetches an image through the proxy; rejects if the response isn't an image. */
        async fetchImage(url) {
            const response = await request(url);
            if (response.status >= 400) throw new Error(`${url} responded ${response.status}`);
            const type = (response.headers.find(([name]) => name.toLowerCase() === "content-type")?.[1] ?? "").split(";")[0].trim();
            const buffer = await new Response(response.body).arrayBuffer();
            const iconLike = type.startsWith("image/") || (/\.ico(\?|$)/.test(url) && type === "application/octet-stream");
            if (!buffer.byteLength || !iconLike) throw new Error(`${url} is not an image`);
            return new Blob([buffer], { type: type.startsWith("image/") ? type : "image/x-icon" });
        },

        /**
         * Quietly opens a connection to a site the visitor is likely to open next (a hovered bookmark, say), so the
         * real navigation starts with the handshake done. Only runs once the engine is ready, once per site per minute.
         */
        async prefetch(url) {
            if (state.status !== "ready" || !/^https?:\/\//i.test(url)) return;
            const origin = new URL(url).origin;
            if (Date.now() - (prefetched.get(origin) ?? 0) < PREFETCH_COOLDOWN_MS) return;
            prefetched.set(origin, Date.now());
            try {
                const response = await request(url);
                response.body?.cancel?.();
            } catch { /* a failed prefetch changes nothing */ }
        },
    };
}

function shared() {
    try {
        return window.parent !== window ? window.parent.jx?.proxy : undefined;
    } catch {
        return undefined; // cross-origin parent
    }
}

export const proxy = shared() ?? create();
