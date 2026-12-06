// Static proxy runtime: Scramjet controller + service worker, tunnelled over a Wisp server.
// Exposes window.proxy with { createFrame, frame, fetchText, fetchImage, wispUrl }.
(() => {
    const DEFAULT_WISP = "wss://wisp.mercurywork.shop/";
    const WISP_KEY = "wispUrl";
    const MAX_REDIRECTS = 5;

    const wispUrl = () => {
        try { return localStorage.getItem(WISP_KEY) || DEFAULT_WISP; } catch { return DEFAULT_WISP; }
    };

    const loadScript = (src) => new Promise((resolve, reject) => {
        const script = Object.assign(document.createElement("script"), { src, onload: resolve, onerror: reject });
        document.head.append(script);
    });

    let controllerPromise;
    const getController = () => (controllerPromise ??= createController());

    async function createController() {
        if (!("serviceWorker" in navigator)) throw new Error("service workers are not available in this browser");
        const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        const ready = await navigator.serviceWorker.ready;
        await loadScript("/scramjet/scramjet.js");
        await loadScript("/controller/controller.api.js");
        const { default: EpoxyTransport } = await import("/epoxy/index.mjs");
        const controller = new $scramjetController.Controller({
            serviceworker: registration.active ?? ready.active,
            transport: new EpoxyTransport({ wisp: wispUrl() }),
        });
        await controller.wait();
        return controller;
    }

    /** Creates a proxied frame bound to `iframe`. Call `.go(url)`, `.back()`, `.forward()`, `.reload()` on it. */
    async function createFrame(iframe) {
        return (await getController()).createFrame(iframe);
    }

    /** Loads `url` in `iframe` through the proxy. Rejects if the proxy cannot start. */
    async function frame(iframe, url) {
        (await createFrame(iframe)).go(url);
    }

    // Raw transport request that follows redirects itself (the transport returns them untouched).
    async function request(url) {
        const controller = await getController();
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

    /** Fetches text through the proxy transport, which is not subject to the browser's CORS rules. */
    async function fetchText(url) {
        const response = await request(url);
        if (response.status >= 400) throw new Error(`${url} responded ${response.status}`);
        return new Response(response.body).text();
    }

    /** Fetches an image through the proxy and returns an object URL, or rejects if it isn't an image. */
    async function fetchImage(url) {
        const response = await request(url);
        if (response.status >= 400) throw new Error(`${url} responded ${response.status}`);
        const type = (response.headers.find(([name]) => name.toLowerCase() === "content-type")?.[1] ?? "").split(";")[0].trim();
        const buffer = await new Response(response.body).arrayBuffer();
        const looksLikeIcon = type.startsWith("image/") || (/\.ico(\?|$)/.test(url) && type === "application/octet-stream");
        if (!buffer.byteLength || !looksLikeIcon) throw new Error(`${url} is not an image`);
        return URL.createObjectURL(new Blob([buffer], { type: type.startsWith("image/") ? type : "image/x-icon" }));
    }

    window.proxy = { createFrame, frame, fetchText, fetchImage, wispUrl, defaultWisp: DEFAULT_WISP, wispKey: WISP_KEY };
})();
