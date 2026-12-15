import { read, watch, write } from "./store.js";
import { isWeb } from "./url.js";
import { settings } from "./settings.js";

const KEY = "history";
const MAX_ENTRIES = 2000;
const REVISIT_WINDOW_MS = 30_000;

const list = () => read(KEY, []);

export const history = {
    list,
    watch: (callback) => watch(KEY, callback),

    /** Records a visit. A reload of the same address within a few seconds updates the entry instead of adding one. */
    record(url, title = "") {
        if (!isWeb(url) || !settings.get("saveHistory")) return;
        const items = list();
        const last = items[0];
        if (last?.url === url && Date.now() - last.ts < REVISIT_WINDOW_MS) {
            items[0] = { ...last, title: title || last.title };
        } else {
            items.unshift({ id: crypto.randomUUID(), url, title, ts: Date.now() });
        }
        write(KEY, items.slice(0, MAX_ENTRIES));
    },

    /** Fills in the title of the newest entry for `url` once the page has loaded it. */
    setTitle(url, title) {
        if (!settings.get("saveHistory")) return;
        const items = list();
        const entry = items.find((item) => item.url === url);
        if (!entry || entry.title === title) return;
        entry.title = title;
        write(KEY, items);
    },

    remove: (id) => write(KEY, list().filter((item) => item.id !== id)),
    clear: () => write(KEY, []),
};
