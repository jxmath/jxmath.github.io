// node --no-warnings tests/transport.test.mjs
import assert from "node:assert/strict";
import { createTransport } from "../app/js/lib/transport/index.js";
import { createServerPool } from "../app/js/lib/wisp.js";

// the server pool persists its list in localStorage
const data = new Map();
globalThis.localStorage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), removeItem: (key) => data.delete(key) };
globalThis.window = Object.assign(new EventTarget(), globalThis.window);

const PLAIN = [["content-type", "text/plain; charset=utf-8"], ["content-security-policy", "sandbox"], ["etag", "x"]];
const url = (href) => new URL(href);
const type = (response) => response.headers.find(([name]) => name === "content-type")[1];

class Fake {
    constructor(options) { this.wisp = options?.wisp; }
    inits = 0;
    dead = false;
    failures = [];
    calls = 0;
    async init() { this.inits += 1; this.dead = false; }
    async request() {
        this.calls += 1;
        if (this.dead || this.wisp === "wss://down") throw new Error("Hyper client: Wisp(MuxTaskEnded)");
        const failure = this.failures.shift();
        if (failure) throw new Error(failure);
        return { status: 200, headers: PLAIN };
    }
}
const make = (Base = Fake, pool) => new (createTransport(Base, pool))();

// a dropped Wisp socket is rebuilt once, however many requests hit it
const wisp = make();
await wisp.init();
wisp.dead = true;
const results = await Promise.all([1, 2, 3].map(() => wisp.request(url("https://example.com/a.js"))));
assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
assert.equal(wisp.inits, 2, "three failures share one reconnect");

// a flaky TLS handshake is retried and the page still loads
const flaky = make();
flaky.failures = ["Hyper client: Connect, Io(UnexpectedEof, tls handshake eof)", "tls handshake eof"];
assert.equal((await flaky.request(url("https://example.com/"))).status, 200);
assert.equal(flaky.calls, 3, "two failures, then success");

// a site that never completes the handshake gets an error page, not an exception
const down = make();
down.failures = Array(10).fill("Hyper client: Connect, Io(UnexpectedEof, tls handshake eof)");
const page = await down.request(url("https://down.example/"));
assert.equal(page.status, 502);
assert.match(await new Response(page.body).text(), /couldn&#39;t connect to down\.example/);
assert.equal(down.calls, 3, "retries are bounded");

// requests with a body are never repeated
const posting = make();
posting.failures = ["tls handshake eof"];
assert.equal((await posting.request(url("https://example.com/"), "POST", "data")).status, 502);
assert.equal(posting.calls, 1);

// real bugs are not hidden
class Broken extends Fake { async request() { throw new TypeError("bad header"); } }
await assert.rejects(make(Broken).request(url("https://example.com/")), /bad header/);

// jsDelivr html is served as a page; everything else is untouched
const game = await make().request(url("https://cdn.jsdelivr.net/gh/freebuisness/html@main/66-fix2.html"));
assert.match(type(game), /^text\/html/);
assert.ok(!game.headers.some(([name]) => name === "content-security-policy"), "the sandbox CSP is dropped");
assert.ok(game.headers.some(([name]) => name === "etag"), "other headers survive");
assert.match(type(await make().request(url("https://cdn.jsdelivr.net/gh/x/y@main/readme.txt"))), /^text\/plain/);
assert.match(type(await make().request(url("https://example.com/page.html"))), /^text\/plain/);

// when the server itself is gone, requests move to the next server (once, however many are in flight)
let failovers = 0;
const pool = { async failover() { failovers += 1; return "wss://up"; } };
const moving = new (createTransport(Fake, pool))({ wisp: "wss://down" });
const moved = await Promise.all([1, 2, 3].map(() => moving.request(url("https://example.com/"))));
assert.deepEqual(moved.map((r) => r.status), [200, 200, 200]);
assert.equal(failovers, 1, "one failover for three requests");
assert.equal(moving.wisp, "wss://up");

// with no server left, the error page appears instead of a crash
const stranded = new (createTransport(Fake, { async failover() { return null; } }))({ wisp: "wss://down" });
assert.equal((await stranded.request(url("https://example.com/"))).status, 502);

// the server pool picks the fastest working server and skips dead ones on failover
const fake = (table) => async (address) => table[address] ?? { ok: false, error: "down" };
const servers = createServerPool({ connect: fake({ "wss://b": { ok: true, ms: 40 }, "wss://c": { ok: true, ms: 90 } }) });
servers.setList(["wss://a", "wss://b", "wss://c"]);
assert.equal(await servers.select(), "wss://b", "first server to answer wins");
const switched = [];
servers.onSwitch((to, from) => switched.push([from, to]));
assert.equal(await servers.failover(), "wss://c", "skips the dead one and the current one");
assert.deepEqual(switched, [["wss://b", "wss://c"]]);
assert.equal(servers.status.get("wss://b").ok, false, "the dropped server is marked down");
const none = createServerPool({ connect: fake({}) });
none.setList(["wss://a"]);
assert.equal(await none.select(), "wss://a", "falls back to the first listed when none answer");
assert.equal(await none.failover(), null);

console.log("transport: ok");

// ---------- blocking, direct route, cache ----------
const { createBlocklist, parseList, listed } = await import("../app/js/lib/blocklist.js");
const { safeSearch } = await import("../app/js/lib/transport/filter.js");
const { lifetime } = await import("../app/js/lib/transport/cache.js");

const domains = parseList("# comment\nbad.example\n");
assert.ok(listed(domains, "cdn.bad.example") && listed(domains, "bad.example"));
assert.ok(!listed(domains, "notbad.example") && !listed(domains, "example"));

const blocklist = { ready: async () => {}, check: (host) => ({ "adult.example": "porn", "ads.example": "ads" })[host] ?? "" };
let adsOn = true;
let counted = 0;
const guarded = new (createTransport(Fake, null, { filter: { blocklist, adsEnabled: () => adsOn, onAdBlocked: () => (counted += 1) } }))();
const stopped = await guarded.request(url("https://adult.example/"), "GET", null, []);
assert.equal(stopped.status, 403);
const notice = await new Response(stopped.body).text();
assert.ok(notice.includes("<h1>taz blocked this request</h1>") && notice.includes("yo dude stop fucking gooning on your school chromebook 😭"));
assert.equal(guarded.calls, 0, "a blocked site is never contacted");
const script = await guarded.request(url("https://ads.example/tag.js"), "GET", null, [["accept", "*/*"]]);
assert.equal(script.status, 200);
assert.equal(await new Response(script.body).text(), "");
assert.equal(counted, 1);
adsOn = false;
await guarded.request(url("https://ads.example/tag.js"), "GET", null, []);
assert.equal(guarded.calls, 1, "ad blocking can be switched off");
assert.equal((await guarded.request(url("https://adult.example/x"), "GET", null, [])).status, 403, "adult blocking can't");

// real names: the built-in patterns work before any list has loaded
const real = createBlocklist();
assert.equal(real.check("www.pornhub.com"), "porn");
assert.equal(real.check("site.xxx"), "porn");
assert.equal(real.check("essex.ac.uk"), "");

assert.equal(safeSearch(url("https://duckduckgo.com/?q=a&kp=-2")).searchParams.get("kp"), "1");
assert.equal(safeSearch(url("https://www.google.com/search?q=a")).searchParams.get("safe"), "active");
assert.equal(safeSearch(url("https://example.com/search?q=a")).search, "?q=a");

const asset = (control, type = "text/javascript") => ({ status: 200, headers: [["content-type", type], ["cache-control", control]] });
assert.equal(lifetime(asset("public, max-age=600"), []), 600);
assert.equal(lifetime(asset("private, max-age=600"), []), 0);
assert.equal(lifetime(asset("max-age=600", "text/html"), []), 0);
assert.equal(lifetime(asset("max-age=600"), [["cookie", "a=1"]]), 0);

console.log("filter and cache: ok");

// jsDelivr is fetched directly, and goes through the tunnel when the network blocks it
const { direct } = await import("../app/js/lib/transport/direct.js");
const cdn = url("https://cdn.jsdelivr.net/gh/x/y@main/a.js");
let attempts = 0;
const open = new (direct(Fake, { fetch: async () => new Response("ok", { headers: { "content-type": "text/javascript", "content-encoding": "br" } }) }))();
const fetched = await open.request(cdn, "GET", null, []);
assert.equal(await new Response(fetched.body).text(), "ok");
assert.ok(!fetched.headers.some(([name]) => name === "content-encoding"));
assert.equal(open.calls, 0);
const shut = new (direct(Fake, { fetch: async () => { attempts += 1; throw new TypeError("blocked"); } }))();
for (let i = 0; i < 5; i += 1) assert.equal((await shut.request(cdn, "GET", null, [])).status, 200);
assert.equal(attempts, 3, "stops trying a blocked route");
assert.equal(shut.calls, 5);
console.log("direct: ok");

// ---------- backup values survive the trip through JSON ----------
const { encode, decode } = await import("../app/js/lib/backup.js");
const original = { when: new Date(5), bytes: new Int8Array([1, -2]), buffer: new Uint8Array([9]).buffer, map: new Map([["a", new Set([1])]]), list: [undefined, NaN, null], $: "u" };
const copy = decode(JSON.parse(JSON.stringify(await encode(original))));
assert.deepStrictEqual(copy, original);
assert.equal(await decode(JSON.parse(JSON.stringify(await encode(new Blob(["hi"]))))).text(), "hi");
console.log("backup: ok");
