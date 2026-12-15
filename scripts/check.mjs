// Run with `npm run check`. Static sanity checks so a broken page never reaches the live site.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const APP = join(ROOT, "app");
const TOKENS = ["--bg", "--strip", "--chrome", "--field", "--surface", "--surface-2", "--surface-3", "--line", "--text", "--soft", "--muted", "--accent", "--on-accent", "--danger", "--star", "--title"];
const THEMES = ["midnight", "nebula", "eclipse", "starlight", "aurora", "sunset", "ocean", "rose", "forest", "crimson", "mono", "amber"];
const ROUTES = ["home", "games", "watch", "music", "chat", "extensions", "settings", "history", "notfound"]; // devtools is a docked panel, not a page

const failures = [];
const fail = (message) => failures.push(message);
const read = (path) => readFileSync(path, "utf8");
const walk = (dir) => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
});

// 1. every script parses (modules and classic scripts alike)
const scripts = walk(join(APP, "js")).filter((file) => file.endsWith(".js")).concat(join(APP, "env.js"));
for (const file of scripts) {
    try { execFileSync(process.execPath, ["--check", file], { stdio: "pipe" }); } catch (error) { fail(`syntax error in ${relative(ROOT, file)}\n${error.stderr}`); }
}

// 2. every route has a page, every page loads files that exist, and imports resolve
for (const route of ROUTES) if (!existsSync(join(APP, "pages", `${route}.html`))) fail(`missing page for jxmath://${route}`);
const pages = [join(APP, "index.html"), join(ROOT, "404.html"), ...ROUTES.map((route) => join(APP, "pages", `${route}.html`))];
for (const page of pages) {
    const html = read(page);
    const name = relative(ROOT, page);
    if (!html.includes("boot.js")) fail(`${name}: missing boot.js (theme would flash on load)`);
    const base = page.endsWith("404.html") ? APP : join(page, "..");
    for (const [, path] of html.matchAll(/(?:href|src)="((?:\.\.\/)?(?:css|js|fonts|images)\/[^"#?]+)"/g)) {
        if (!existsSync(join(base, path))) fail(`${name}: ${path} does not exist`);
    }
}
for (const file of scripts) {
    for (const [, path] of read(file).matchAll(/from "(\.[^"]+)"/g)) {
        if (!existsSync(join(file, "..", path))) fail(`${relative(ROOT, file)}: import ${path} does not exist`);
    }
}

// 3. every theme defines every token
const css = read(join(APP, "css", "tokens.css"));
for (const theme of THEMES) {
    const block = css.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`))?.[1];
    if (!block) { fail(`theme "${theme}" is missing from tokens.css`); continue; }
    for (const token of TOKENS) if (!block.includes(`${token}:`)) fail(`theme "${theme}" is missing ${token}`);
}

// 4. every ad placement used in a page is configured, and every tab cloak icon exists
const ads = read(join(APP, "js", "config", "ads.js"));
for (const page of pages) {
    for (const [, placement] of read(page).matchAll(/data-ad="([\w-]+)"/g)) {
        if (!ads.includes(`"${placement}"`)) fail(`${relative(ROOT, page)}: ad placement "${placement}" is not in config/ads.js`);
    }
}
for (const [, icon] of read(join(APP, "js", "lib", "cloaks.js")).matchAll(/icon: "(images\/cloaks\/[^"]+)"/g)) {
    if (!existsSync(join(APP, icon))) fail(`missing cloak icon ${icon}`);
}

// 5. the blocklist snapshots the proxy ships with are there
for (const list of ["porn", "ads"]) {
    if (!existsSync(join(APP, "lists", `${list}.txt.gz`))) fail(`missing blocklist app/lists/${list}.txt.gz`);
}

if (failures.length) {
    console.error(`\n${failures.length} problem(s):\n- ${failures.join("\n- ")}\n`);
    process.exit(1);
}
console.log(`ok: ${scripts.length} scripts, ${pages.length} pages, ${THEMES.length} themes`);
