import { read, watch, write } from "./store.js";
import { canonical } from "./url.js";

const KEY = "bookmarks";
const MAX_BOOKMARKS = 14;

const brand = (name, url, file, ext = "svg") => ({ id: `default-${name}`, name, url, icon: `images/brands/${file}.${ext}` });

const DEFAULTS = [
    brand("youtube", "https://www.youtube.com/", "youtube"),
    brand("discord", "https://discord.com/app", "discord"),
    brand("instagram", "https://www.instagram.com/", "instagram", "png"),
    brand("tiktok", "https://www.tiktok.com/", "tiktok"),
    brand("spotify", "https://open.spotify.com/", "spotify"),
    brand("twitch", "https://www.twitch.tv/", "twitch"),
];

const defaultIcons = new Map(DEFAULTS.map((item) => [item.id, item.icon]));
const list = () => (read(KEY, null) ?? DEFAULTS).map((item) => (defaultIcons.has(item.id) ? { ...item, icon: defaultIcons.get(item.id) } : item));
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
