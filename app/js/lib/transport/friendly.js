import { classify, errorPage } from "./errors.js";
import { header } from "./filter.js";

// A page that hasn't started arriving by now isn't going to. Only pages get this limit: long-polling requests
// inside them may rightly stay open longer.
const PAGE_TIMEOUT_MS = 30_000;

function withDeadline(promise, ms) {
    let timer;
    const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timed out")), ms); });
    return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

/**
 * Turns a failed request into a readable 502 page instead of an exception, so the service worker never shows its raw
 * "Internal Service Worker Error". Unexplained errors on anything but a page still throw, so real bugs stay visible.
 */
export function friendly(Transport) {
    return class extends Transport {
        async request(remote, method, body, headers, signal) {
            const isPage = header(headers, "accept").startsWith("text/html");
            try {
                const pending = super.request(remote, method, body, headers, signal);
                return await (isPage && !body ? withDeadline(pending, PAGE_TIMEOUT_MS) : pending);
            } catch (error) {
                const kind = globalThis.navigator?.onLine === false ? "offline" : classify(error);
                if (signal?.aborted || (kind === "unknown" && !isPage)) throw error;
                console.warn(`${remote.href}: ${error?.message ?? error}`);
                return {
                    status: 502,
                    statusText: "Bad Gateway",
                    headers: [["content-type", "text/html; charset=utf-8"], ["cache-control", "no-store"]],
                    body: new Response(errorPage(remote, kind)).body,
                };
            }
        }
    };
}
