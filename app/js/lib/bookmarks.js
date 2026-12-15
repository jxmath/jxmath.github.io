import { read, watch, write } from "./store.js";
import { canonical } from "./url.js";

const KEY = "bookmarks";
const MAX_BOOKMARKS = 14;

// older versions shipped six default sites with bundled icons; the icon paths are dropped, the bookmarks stay
const list = () => read(KEY, []).map(({ icon, ...item }) => item);
const save = (items) => write(KEY, items);

export const bookmarks = {
    list,
    max: MAX_BOOKMARKS,
    find: (url) => list().find((item) => canonical(item.url) === canonical(url)),
    watch: (callback) => watch(KEY, callback),

    /** Returns the new bookmark, or an { error } object when it can't be added. */
    add({ name, url, icon }) {
        const items = list();
        if (items.length >= MAX_BOOKMARKS) return { error: `you can only keep ${MAX_BOOKMARKS} bookmarks` };
        if (items.some((item) => canonical(item.url) === canonical(url))) return { error: "that site is already bookmarked" };
        const item = { id: crypto.randomUUID(), name, url, ...(icon && { icon }) };
        save([...items, item]);
        return item;
    },

    update(id, patch) {
        const items = list();
        if (items.some((item) => item.id !== id && canonical(item.url) === canonical(patch.url ?? ""))) {
            return { error: "that site is already bookmarked" };
        }
        save(items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
        return {};
    },

    remove: (id) => save(list().filter((item) => item.id !== id)),

    toggle(url, name) {
        const existing = bookmarks.find(url);
        if (existing) {
            bookmarks.remove(existing.id);
            return { added: false };
        }
        const result = bookmarks.add({ name, url });
        return result.error ? result : { added: true };
    },
};
