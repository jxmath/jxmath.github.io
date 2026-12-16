// Shared start-up for every internal page: theme, stars, search lights, ads, and a handle on the browser around it.
import { followSettings } from "../lib/settings.js";
import { enhanceSearchBars } from "../lib/searchbar.js";
import { startStars } from "../lib/starfield.js";
import { mountAds } from "../lib/ads.js";

// Opened on its own rather than inside the browser: send it to the browser.
if (window.parent === window) {
    const route = location.pathname.split("/").pop().replace(".html", "");
    location.replace(`../index.html#${route}`);
}

export const shell = window.parent.jx;

// every page opens at its top, whatever the last one was scrolled to
history.scrollRestoration = "manual";
addEventListener("load", () => scrollTo(0, 0));

export function bootPage({ stars = true, rails = true } = {}) {
    followSettings();
    if (stars) startStars();
    enhanceSearchBars();
    mountAds(document, { rails });
    document.addEventListener("keydown", (event) => shell?.tabs.keydown(event), true);
}

/** Warms the connection to `url` once the pointer has rested on `element`, and only if nothing else is loading. */
export function prefetchOnHover(element, url, dwellMs = 300) {
    let timer = 0;
    element.addEventListener("pointerenter", () => {
        timer = setTimeout(() => { if (!shell.busy()) shell.proxy.prefetch(url()); }, dwellMs);
    });
    element.addEventListener("pointerleave", () => clearTimeout(timer));
}

/** Navigates the tab this page lives in (or a new one with { newTab: true }). */
export const go = (input, options = {}) => shell.navigate(input, { from: window, ...options });
