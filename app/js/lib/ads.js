import { ADS } from "../config/ads.js";

const wide = () => matchMedia(ADS.wideQuery).matches;

function loadProviderScripts() {
    if (document.documentElement.dataset.adScripts) return;
    document.documentElement.dataset.adScripts = "on";
    for (const src of ADS.scripts) {
        const script = Object.assign(document.createElement("script"), { src, async: true });
        script.dataset.cfasync = "false";
        document.head.append(script);
    }
}

// Banner code runs in a sandboxed frame with no access to this site's storage or DOM.
// Clicks open in a new tab, so an ad can never navigate the browser away.
function bannerFrame({ key, width, height, script, container }) {
    const frame = document.createElement("iframe");
    frame.width = width;
    frame.height = height;
    frame.title = "advertisement";
    frame.loading = "lazy";
    frame.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox");
    const body = container
        ? `<div id="${container}"></div><script async data-cfasync="false" src="${script}"><\/script>`
        : `<script>atOptions={'key':'${key}','format':'iframe','height':${height},'width':${width},'params':{}};<\/script>
<script data-cfasync="false" src="${ADS.invokeHost}/${key}"><\/script>`;
    frame.srcdoc = `<!doctype html><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;overflow:hidden;background:transparent}</style>${body}`;
    return frame;
}

function fill(slot) {
    const [wideUnit, narrowUnit = wideUnit] = ADS.placements[slot.dataset.ad] ?? [];
    const rail = slot.classList.contains("rail");
    const fits = !rail || matchMedia(ADS.railQuery).matches;
    // a window too short for the tall unit gets the short one
    const name = rail && wideUnit === "skyscraper" && innerHeight < 640 ? "halfsky" : wide() ? wideUnit : narrowUnit;
    const unit = fits ? ADS.units[name] : null;
    const signature = unit?.key ?? "";
    if (slot.dataset.filled === signature) return;
    slot.dataset.filled = signature;

    if (!signature) {
        slot.dataset.state = "off";
        slot.replaceChildren();
        return;
    }
    slot.dataset.state = "on";
    slot.style.setProperty("--ad-h", `${unit.height}px`);
    const box = Object.assign(document.createElement("div"), { className: "ad-box" });
    box.append(bannerFrame(unit));
    const parts = [Object.assign(document.createElement("span"), { className: "ad-label", textContent: "advertisement" }), box];
    if (ADS.smartLink) {
        parts.push(Object.assign(document.createElement("a"), { className: "ad-link", href: ADS.smartLink, target: "_blank", rel: "noopener noreferrer sponsored", textContent: "sponsored link" }));
    }
    slot.replaceChildren(...parts);
}

// An ad blocker either hides anything that looks like an ad or refuses the ad server's requests.
async function blocked() {
    const bait = Object.assign(document.createElement("div"), { className: "adsbox ad-banner ad-placement pub_300x250", textContent: "\u00a0" });
    bait.style.cssText = "position:absolute;left:-999px;width:10px;height:10px";
    document.body.append(bait);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const style = getComputedStyle(bait);
    const hidden = !bait.offsetHeight || style.display === "none" || style.visibility === "hidden";
    bait.remove();
    if (hidden) return true;
    try {
        await fetch(`${ADS.invokeHost}/${ADS.units.mobile.key}`, { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(4000) });
        return false;
    } catch (error) {
        return error.name !== "TimeoutError"; // a slow network isn't a blocker
    }
}

let checked = null;

function addRails(sides) {
    document.body.classList.add("has-rails");
    return sides.map((side) => {
        const rail = Object.assign(document.createElement("aside"), { className: `ad rail ${side}` });
        rail.dataset.ad = `rail-${side}`;
        document.body.append(rail);
        return rail;
    });
}

/**
 * Fills every `<aside class="ad" data-ad="placement">` under `root`, plus side rails when asked (true for both, or a list of sides).
 * With an ad blocker on, nothing is drawn and no space is kept.
 * Space is reserved from the unit's size before the ad loads, and slots refill when the screen crosses a breakpoint.
 */
export async function mountAds(root = document, { rails = false } = {}) {
    if (await (checked ??= blocked())) return;
    const slots = [...root.querySelectorAll("[data-ad]"), ...(rails ? addRails(rails === true ? ["left", "right"] : rails) : [])];
    const refresh = () => { loadProviderScripts(); slots.forEach(fill); };
    refresh();
    for (const query of [ADS.wideQuery, ADS.railQuery]) matchMedia(query).addEventListener("change", refresh);
}
