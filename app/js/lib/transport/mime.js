// jsDelivr serves .html files as text/plain (with a locked-down CSP), so a game hosted there shows its source code
// instead of running. Fixing the response type here, before the proxy rewrites the page, makes it load as a page.
const HTML_HOSTS = ["cdn.jsdelivr.net"];
const HTML_PATH = /\.html?$/i;
const HTML_TYPE = "text/html; charset=utf-8";
const DROPPED_HEADERS = /^(content-type|content-security-policy|x-content-type-options)$/i;

const isPlainText = ([name, value]) => name.toLowerCase() === "content-type" && /^text\/plain/i.test(value);

export function fixHtmlMime(Transport) {
    return class extends Transport {
        async request(remote, ...rest) {
            const response = await super.request(remote, ...rest);
            const isHtmlFile = HTML_HOSTS.includes(remote.hostname) && HTML_PATH.test(remote.pathname);
            if (!isHtmlFile || !response.headers.some(isPlainText)) return response;
            const headers = response.headers.filter(([name]) => !DROPPED_HEADERS.test(name));
            return { ...response, headers: [...headers, ["content-type", HTML_TYPE]] };
        }
    };
}
