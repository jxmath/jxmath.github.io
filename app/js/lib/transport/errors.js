// Classifies low-level proxy failures and renders the page shown when a site can't be reached.
const WISP = /wisp|mux task|multiplexor|websocket/i;
const DNS = /dns|failed to lookup|no such host|name or service|not known|resolve/i;
const TRANSIENT = /tls handshake|unexpected ?eof|connection (?:reset|closed|aborted|refused)|broken pipe|timed? ?out/i;
const CONNECT = /hyper client|connect/i;

/** "wisp" (proxy socket died), "dns", "transient" (worth retrying), "connect", or "unknown" (a bug, not a network problem). */
export function classify(error) {
    const text = String(error?.message ?? error);
    if (WISP.test(text)) return "wisp";
    if (DNS.test(text)) return "dns";
    if (TRANSIENT.test(text)) return "transient";
    return CONNECT.test(text) ? "connect" : "unknown";
}

const escape = (text) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const MESSAGES = {
    dns: (host) => [`couldn't find ${host}`, "check the address for typos, or try again in a moment."],
    offline: () => ["you're offline", "check the wifi, then try again."],
    unknown: (host) => [`something broke loading ${host}`, "try again. if it keeps happening, the site may not work through a proxy."],
    wisp: () => ["proxy connection lost", "the proxy server dropped the connection. try again, or pick another proxy server in settings."],
    transient: (host) => [`couldn't connect to ${host}`, "the connection dropped. check the address for typos. the site may also be down or blocking the proxy."],
    connect: (host) => [`couldn't connect to ${host}`, "the site didn't answer. it may be down or blocking the proxy."],
};

export function errorPage(remote, kind) {
    const [title, detail] = (MESSAGES[kind] ?? MESSAGES.connect)(remote.hostname);
    return `<!doctype html><meta charset="utf-8"><meta name="jx-error" content="${kind}"><title>${escape(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:10px;padding:24px;background:#11131c;color:#c9d4f2;font:16px system-ui,sans-serif;text-align:center}
h1{margin:0;color:#c9c8f5;font-size:1.6rem}p{margin:0;max-width:44ch;color:#9aa0bd}button{margin-top:6px;min-width:160px;padding:10px 24px;background:#c4c3f6;border:0;border-radius:999px;color:#14152a;font:inherit;cursor:pointer}</style>
<h1>${escape(title)}</h1><p>${escape(detail)}</p><button data-retry onclick="location.reload()">try again</button><button data-back onclick="history.back()">go back</button>`;
}
