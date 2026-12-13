// The pool of Wisp servers the proxy can tunnel through. It probes them, picks the fastest that answers, and
// moves to the next one when the current one dies. Servers can be added or removed in settings.
import { read, readString, remove, write } from "./store.js";

// Candidates tried in parallel at start-up; one that is down costs nothing but its probe.
export const DEFAULT_SERVERS = ["wss://wisp.mercurywork.shop/", "wss://anura.pro/"];

const LIST_KEY = "wispServers";
const LEGACY_KEY = "wispUrl"; // the single custom server older versions saved
const PROBE_TIMEOUT_MS = 3000;

/** Opens a Wisp socket once and reports whether it worked and how long it took. */
function openSocket(url, timeoutMs) {
    return new Promise((resolve) => {
        const started = performance.now();
        let socket;
        const done = (result) => {
            clearTimeout(timer);
            try { socket?.close(); } catch { /* already closed */ }
            resolve(result);
        };
        const timer = setTimeout(() => done({ ok: false, error: "timed out" }), timeoutMs);
        try {
            socket = new WebSocket(url);
        } catch (error) {
            return done({ ok: false, error: String(error.message ?? error) });
        }
        socket.onopen = () => done({ ok: true, ms: Math.round(performance.now() - started) });
        socket.onerror = () => done({ ok: false, error: "connection failed" });
    });
}

export function createServerPool({ connect = openSocket } = {}) {
    const status = new Map(); // url -> { ok, ms?, error? }
    const changeListeners = new Set();
    const switchListeners = new Set();
    let current = null;

    const emit = () => changeListeners.forEach((listener) => listener());

    function list() {
        const custom = read(LIST_KEY, null);
        if (custom?.length) return custom;
        const legacy = readString(LEGACY_KEY);
        return legacy ? [legacy, ...DEFAULT_SERVERS.filter((url) => url !== legacy)] : DEFAULT_SERVERS;
    }

    async function probe(url, timeoutMs = PROBE_TIMEOUT_MS) {
        const result = await connect(url, timeoutMs);
        status.set(url, result);
        emit();
        return result;
    }

    /** Probes every server at once and settles on the first that answers (or the first listed if none do). */
    async function select() {
        const urls = list();
        const winner = await new Promise((resolve) => {
            let remaining = urls.length;
            for (const url of urls) {
                probe(url).then((result) => {
                    remaining -= 1;
                    if (result.ok) resolve(url);
                    else if (!remaining) resolve(null);
                });
            }
        });
        current = winner ?? urls[0];
        emit();
        return current;
    }

    /** The current server stopped working: move to the next one that answers. Resolves to its URL, or null. */
    async function failover() {
        if (current) status.set(current, { ok: false, error: "connection dropped" });
        for (const url of list().filter((candidate) => candidate !== current)) {
            if (!(await probe(url)).ok) continue;
            const from = current;
            current = url;
            emit();
            switchListeners.forEach((listener) => listener(url, from));
            return url;
        }
        emit();
        return null;
    }

    return {
        list,
        status,
        probe,
        select,
        failover,
        current: () => current ?? list()[0],
        setList(urls) { urls.length ? write(LIST_KEY, urls) : remove(LIST_KEY); remove(LEGACY_KEY); current = null; emit(); },
        subscribe(listener) { changeListeners.add(listener); return () => changeListeners.delete(listener); },
        onSwitch(listener) { switchListeners.add(listener); return () => switchListeners.delete(listener); },
    };
}
