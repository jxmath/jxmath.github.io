import { cached } from "./cache.js";
import { direct } from "./direct.js";
import { filtered } from "./filter.js";
import { friendly } from "./friendly.js";
import { fixHtmlMime } from "./mime.js";
import { resilient } from "./resilient.js";

/**
 * The Epoxy transport with, from the inside out: self-healing connection with server failover, a cache for static files,
 * a direct route for jsDelivr, correct HTML types for hosted games, ad and adult-site blocking, and readable errors.
 * The cache, direct route and blocking are only added when asked for.
 */
export function createTransport(Transport, pool, { filter, speed = false } = {}) {
    let Wrapped = resilient(Transport, pool);
    if (speed) Wrapped = direct(cached(Wrapped));
    Wrapped = fixHtmlMime(Wrapped);
    if (filter) Wrapped = filtered(Wrapped, filter);
    return friendly(Wrapped);
}
