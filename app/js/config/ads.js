// The single place ad providers, unit keys and placements are configured.
// Values can be overridden at deploy time through env.js (see scripts/write-env.mjs).
const env = window.JX_ENV ?? {};

const host = env.JX_AD_INVOKE_HOST ?? "https://bauval.org/22";
const nativeId = "67420830101fec10dbac40d1c57ef793";

export const ADS = {
    // Page-level tags (popunder, social bar). Loaded once per document.
    scripts: [
        env.JX_AD_SCRIPT ?? "https://abscloud.org/1/ade0f6e09d18cf0696d19ed91c9a96d2",
        env.JX_AD_SCRIPT_2 ?? "https://bauval.org/14/b6e489ab07f638f349fbaafb25137bc6",
    ].filter(Boolean),

    // Shown as a labelled link under every ad. It never stands in for a real button.
    smartLink: env.JX_AD_SMART_LINK ?? "https://araplhn.org/4/62864191810c26115574186bebf2c2e5",

    invokeHost: host,
    units: {
        leaderboard: { width: 728, height: 90, key: "73423bc7920d67ce5643893dae21559b" },
        banner: { width: 468, height: 60, key: "e8e1867864471a18b6f7ec20588f86ac" },
        mobile: { width: 320, height: 50, key: "7d0f21a7d391e306c7779c1cffd62e19" },
        rectangle: { width: 300, height: 250, key: "5eb82448014b51db74e6d1c70b7acf97" },
        skyscraper: { width: 160, height: 600, key: "eb75838a51be2ee10aecf2a54fca3ab6" },
        halfsky: { width: 160, height: 300, key: "1e0778fbaf1ec88cd2f9199e92bdb439" },
        native: { width: 728, height: 260, key: nativeId, script: `https://bauval.org/21/${nativeId}`, container: `container-${nativeId}` },
    },

    // Which unit each placement uses on wide screens and on narrow ones.
    wideQuery: "(min-width: 780px)",
    // Side rails only appear when there is room for them beside the page.
    railQuery: "(min-width: 1280px)",
    placements: {
        "rail-left": ["skyscraper"],
        "rail-right": ["halfsky"],
        "home-bottom": ["leaderboard", "mobile"],
        "home-native": ["native"],
        "home-box": ["rectangle"],
        "games-top": ["leaderboard", "mobile"],
        "games-feed": ["leaderboard", "mobile"],
        "games-bottom": ["native"],
        "chat-bottom": ["leaderboard", "mobile"],
        "settings-top": ["banner", "mobile"],
        "settings-bottom": ["rectangle"],
        "history-top": ["leaderboard", "mobile"],
        "history-bottom": ["native"],
        "watch-top": ["leaderboard", "mobile"],
        "watch-bottom": ["rectangle"],
        "music-top": ["banner", "mobile"],
        "music-bottom": ["native"],
        "extensions-top": ["leaderboard", "mobile"],
        "extensions-bottom": ["rectangle"],
    },
};
