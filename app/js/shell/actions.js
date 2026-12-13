import { bookmarks } from "../lib/bookmarks.js";
import { routeUrl } from "../lib/url.js";
import { toast } from "../lib/ui.js";
import { launchBlank, panic } from "./cloak.js";

/** Every browser command in one place, shared by the toolbar, menus and keyboard shortcuts. */
export function createActions(tabs, devtools) {
    const active = () => tabs.active;
    const actions = {
        focusAddress: () => {},
        newTab: () => tabs.create(routeUrl("home")),
        closeTab: () => active() && tabs.close(active()),
        reopenTab: () => tabs.reopen(),
        duplicateTab: () => active() && tabs.duplicate(active()),
        back: () => active()?.back(),
        forward: () => active()?.forward(),
        reload: () => active()?.reload(),
        stop: () => active()?.stop(),
        reloadOrStop: () => (active()?.loading ? active().stop() : active()?.reload()),
        openRoute: (route) => tabs.create(routeUrl(route)),
        goTo: (route) => active()?.open(routeUrl(route)),
        devtools: () => devtools.toggle(active()),
        fullscreen: () => {
            if (document.fullscreenElement) return document.exitFullscreen();
            active()?.pane.requestFullscreen?.();
        },
        print: () => { try { active()?.iframe.contentWindow.print(); } catch { toast("this page can't be printed"); } },
        zoom: (delta) => active() && active().setZoom(delta === 0 ? 1 : active().zoom + delta),
        copyLink: async () => {
            const entry = active()?.entry;
            if (!entry) return;
            try { await navigator.clipboard.writeText(entry.display); toast("link copied"); } catch { toast("couldn't copy the link"); }
        },
        bookmark() {
            const tab = active();
            if (!tab?.entry) return;
            const result = bookmarks.toggle(tab.entry.url, tab.title);
            toast(result.error ?? (result.added ? "bookmark added" : "bookmark removed"));
        },
        openBlank: launchBlank,
        panic,
    };
    return actions;
}
