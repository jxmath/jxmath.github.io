// The single place ad providers, unit keys and placements are configured.
// Values can be overridden at deploy time through env.js (see scripts/write-env.mjs).
const env = window.JX_ENV ?? {};

export const ADS = {
    // Page-level tags (social bar, popunder and similar). Loaded once per document.
    scripts: [env.JX_AD_SCRIPT ?? "https://pl31909741.profitableratecpmnetwork.com/ad/e0/f6/ade0f6e09d18cf0696d19ed91c9a96d2.js"].filter(Boolean),

    // Banner units (Adsterra "iframe" format). Paste a unit key to turn a size on; a size with no key renders nothing.
    invokeHost: env.JX_AD_INVOKE_HOST ?? "https://www.highperformanceformat.com",
    units: {
        leaderboard: { width: 728, height: 90, key: env.JX_AD_KEY_LEADERBOARD ?? "" },
        banner: { width: 468, height: 60, key: env.JX_AD_KEY_BANNER ?? "" },
        mobile: { width: 320, height: 50, key: env.JX_AD_KEY_MOBILE ?? "" },
    },

    // Which unit each placement uses on wide screens and on narrow ones.
    wideQuery: "(min-width: 780px)",
    placements: {
        "home-bottom": ["leaderboard", "mobile"],
        "games-top": ["leaderboard", "mobile"],
        "games-feed": ["leaderboard", "mobile"],
        "games-bottom": ["leaderboard", "mobile"],
        "chat-bottom": ["leaderboard", "mobile"],
        "settings-top": ["leaderboard", "mobile"],
        "settings-bottom": ["banner", "mobile"],
        "history-top": ["leaderboard", "mobile"],
        "history-bottom": ["banner", "mobile"],
        "devtools-bottom": ["banner", "mobile"],
    },
};
