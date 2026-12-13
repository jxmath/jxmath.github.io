import { ADS } from "../config/ads.js";

const wide = () => matchMedia(ADS.wideQuery).matches;

function loadProviderScripts() {
    if (document.documentElement.dataset.adScripts) return;
    document.documentElement.dataset.adScripts = "on";
    for (const src of ADS.scripts) document.head.append(Object.assign(document.createElement("script"), { src, async: true }));
}

// Banner code runs in a sandboxed frame with no access to this site's storage or DOM.
// Clicks open in a new tab, so an ad can never navigate the browser away.
function bannerFrame({ key, width, height }) {
    const frame = document.createElement("iframe");
    frame.width = width;
    frame.height = height;
    frame.title = "advertisement";
    frame.loading = "lazy";
    frame.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox");
    frame.srcdoc = `<!doctype html><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;overflow:hidden;background:transparent}</style>
<script>atOptions={'key':'${key}','format':'iframe','height':${height},'width':${width},'params':{}};<\/script>
<script src="${ADS.invokeHost}/${key}/invoke.js"><\/script>`;
    return frame;
}

function fill(slot) {
    const [wideUnit, narrowUnit = wideUnit] = ADS.placements[slot.dataset.ad] ?? [];
    const unit = ADS.units[wide() ? wideUnit : narrowUnit];
    const signature = unit?.key ? unit.key : "";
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
    slot.replaceChildren(Object.assign(document.createElement("span"), { className: "ad-label", textContent: "advertisement" }), box);
}

/**
 * Fills every `<aside class="ad" data-ad="placement">` under `root`. Space is reserved from the unit's size
 * before the ad loads, and slots refill when the viewport crosses the wide/narrow breakpoint.
 */
export function mountAds(root = document) {
    const slots = [...root.querySelectorAll("[data-ad]")];
    const refresh = () => { loadProviderScripts(); slots.forEach(fill); };
    refresh();
    matchMedia(ADS.wideQuery).addEventListener("change", refresh);
}
