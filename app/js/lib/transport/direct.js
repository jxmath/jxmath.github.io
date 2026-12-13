// Most game files live on jsDelivr, which the browser may fetch itself. That skips the Wisp server entirely (HTTP/2,
// the browser's own cache, no shared tunnel), so it is much faster. If the network blocks it, the tunnel is used.
import { header } from "./filter.js";

const HOSTS = new Set(["cdn.jsdelivr.net"]);
const HEADER_TIMEOUT_MS = 6000;
const GIVE_UP_AFTER = 3; // failures in a row before we stop trying for this visit

export function direct(Transport, { fetch: fetcher = (...args) => fetch(...args) } = {}) {
    let failures = 0;
    return class extends Transport {
        async request(remote, method, body, headers, signal) {
            const eligible = method === "GET" && !body && HOSTS.has(remote.hostname) && !header(headers, "range") && failures < GIVE_UP_AFTER;
            if (eligible) {
                const controller = new AbortController();
                const abort = () => controller.abort();
                signal?.addEventListener("abort", abort, { once: true });
                const timer = setTimeout(abort, HEADER_TIMEOUT_MS);
                try {
                    const response = await fetcher(remote.href, { credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal: controller.signal });
                    failures = 0;
                    // the browser has already decompressed the body, so these two no longer describe it
                    const kept = [...response.headers].filter(([name]) => !/^content-(encoding|length)$/i.test(name));
                    return { status: response.status, statusText: response.statusText, headers: kept, body: response.body };
                } catch (error) {
                    if (signal?.aborted) throw error;
                    failures += 1;
                } finally {
                    clearTimeout(timer);
                }
            }
            return super.request(remote, method, body, headers, signal);
        }
    };
}
