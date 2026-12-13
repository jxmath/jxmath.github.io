import { classify } from "./errors.js";

const RETRY_DELAYS_MS = [250, 700];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Makes a Wisp transport survive what goes wrong in practice:
 * - the shared Wisp socket dies ("MuxTaskEnded"): rebuild it once; if that fails too, switch to another server;
 * - one connection fails mid-handshake (TLS EOF, reset, timeout): retry with a short backoff.
 * Only requests that can safely be repeated (no body) are retried. `pool` is the server pool (optional).
 */
export function resilient(Transport, pool) {
    return class extends Transport {
        generation = 0;
        rebuilding = null;

        async request(remote, method, body, headers, signal) {
            const repeatable = !body;
            let seen = this.generation;
            for (let attempt = 0; ; attempt += 1) {
                try {
                    return await super.request(remote, method, body, headers, signal);
                } catch (error) {
                    if (signal?.aborted || !repeatable) throw error;
                    const kind = classify(error);
                    if (kind === "wisp" && attempt < 2) {
                        if (!(await this.rebuild(seen, attempt === 1))) throw error;
                        seen = this.generation;
                    } else if (kind === "transient" && attempt < RETRY_DELAYS_MS.length) {
                        await sleep(RETRY_DELAYS_MS[attempt]);
                    } else {
                        throw error;
                    }
                }
            }
        }

        /** Rebuilds the connection once however many requests failed on it; `switchServer` moves to another server first. */
        rebuild(seen, switchServer) {
            if (seen !== this.generation) return Promise.resolve(true);
            this.rebuilding ??= (async () => {
                if (switchServer) {
                    const next = await pool?.failover();
                    if (!next) return false;
                    this.wisp = next;
                }
                await this.init();
                this.generation += 1;
                return true;
            })().finally(() => { this.rebuilding = null; });
            return this.rebuilding;
        }
    };
}
