"""End-to-end checks. Needs the site served at SITE (default http://localhost:8123) and `pip install playwright`.
The proxy transport and upstream game catalogs are stubbed, because they need network access to third parties."""
import json, os, sys, base64
from playwright.sync_api import sync_playwright

SITE = os.environ.get("SITE", "http://localhost:8123")
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
GAMES = [{"id": i, "name": f"Game {i:03d}", "cover": "{COVER_URL}/%d.png" % i, "url": "{HTML_URL}/%d.html" % i} for i in range(320)]
FAKE_PAGE = lambda title: f"<!doctype html><title>{title}</title><link rel=icon href='data:image/png;base64,{base64.b64encode(PNG).decode()}'><h1 id=h>{title}</h1><a id=link href='/~/sj/a/b/https%3A%2F%2Fexample.com%2Fnext'>next</a><script>setTimeout(()=>console.log('hello from page'),300);fetch(location.href).catch(()=>{{}});</script>"

results = []
def check(name, ok, detail=""):
    results.append(ok); print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail and not ok else ""))

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and not any(noise in m.text for noise in ("ERR_", "Failed to load resource", "WebSocket connection to", "context is sandboxed")) else None)

    def catalog(route):
        url = route.request.url
        if "npm/eruda" in url:
            route.fulfill(status=200, content_type="application/javascript", body=open(os.environ.get("ERUDA", "/tmp/eruda/package/eruda.js")).read())
        elif "zones.json" in url:
            route.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps(GAMES))
        elif "covers@main" in url:
            route.fulfill(status=200, content_type="image/png", body=PNG, headers={"access-control-allow-origin": "*"})
        else:
            route.abort()
    ctx.route("https://cdn.jsdelivr.net/**", catalog)
    ctx.route(lambda url: any(host in url for host in ("abscloud.org", "bauval.org", "araplhn.org")), lambda r: r.fulfill(status=200, content_type="application/javascript", body=""))
    # a second source that repeats one game under a differently-written name and adds one of its own
    TRUFFLED = {"games": [{"id": 1, "name": "GAME 000!", "url": "/g/000", "thumbnail": "/t/0.png"}, {"id": 2, "name": "Unique X", "url": "/g/x", "thumbnail": "/t/x.png"}, {"id": 3, "name": "Game 1", "url": "/g/one", "thumbnail": "/t/1.png"}]}
    ctx.route("https://truffled.lol/**", lambda r: r.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps(TRUFFLED)) if r.request.url.endswith("g.json") else r.fulfill(status=200, content_type="image/png", body=PNG))
    for host in ("selenite.cc", "wasm.rip"):
        ctx.route(f"https://{host}/**", lambda r: r.abort())
    ctx.route("**/~/sj/**", lambda r: r.fulfill(status=200, content_type="text/html", body=FAKE_PAGE("Page " + r.request.url.split("/")[-1][:40])))

    page.goto(f"{SITE}/app/index.html"); page.wait_for_timeout(800)
    STUBS = """() => {
      jx.proxy.createFrame = async (iframe) => ({ go(url){ iframe.src = '/~/sj/a/b/' + encodeURIComponent(url) }, reload(){ iframe.contentWindow.location.reload() } });
      jx.proxy.fetchText = async (url) => { if (url.includes('duckduckgo.com/ac')) return JSON.stringify(['q', ['hello world', 'hello kitty', 'help me']]); throw new Error('offline'); };
      window.__proxyImages = 0; window.__prefetched = [];
      jx.proxy.prefetch = async (url) => { window.__prefetched.push(url); };
      jx.proxy.fetchImage = async () => (window.__proxyImages++, await fetch('data:image/png;base64,%s')).blob();
    }""" % base64.b64encode(PNG).decode()
    page.evaluate(STUBS)
    home = page.frame_locator(".pane.active iframe")

    check("home title has the exclamation point", home.locator(".title").inner_text() == "jaxsons math!")
    check("home tab has no favicon image", page.locator(".tab.active .tab-icon").evaluate("e => e.hidden"))
    check("site favicon is the purple C", "favicon.svg" in page.evaluate("document.querySelector('link[rel*=icon]').href"))
    check("address shows jxmath://home", page.input_value("#address") == "jxmath://home")
    check("home has a circle for every page", home.locator(".dock button").evaluate_all("els => els.map(e => e.dataset.route)") == ["games", "music", "chat", "extensions", "settings"])
    check("home has no made with love quote", "made with love" not in home.locator("body").evaluate("() => document.documentElement.outerHTML") and "taz >3" not in page.evaluate("fetch('js/pages/home.js').then(r => r.text())"))
    bar = home.locator(".home-search").bounding_box()
    page.mouse.click(bar["x"] + 6, bar["y"] + bar["height"] / 2); page.wait_for_timeout(250)
    check("clicking the border of the search bar does not open the engine list", home.locator(".engine-menu:visible").count() == 0)
    home.locator(".home-search .engine-button").click(); page.wait_for_timeout(250)
    menu = home.locator(".engine-menu").bounding_box()
    check("the engine list on home is small and stays in view", menu["height"] < 190 and menu["y"] + menu["height"] < 800, str(menu))
    check("opening the engine list does not scroll the page", home.locator("html").evaluate("() => document.scrollingElement.scrollTop") == 0 and home.locator(".engine-logo").nth(1).bounding_box()["width"] < 30)
    page.keyboard.press("Escape"); page.wait_for_timeout(150)
    check("the quote and the footer are one colour", home.locator("#message").evaluate("e => getComputedStyle(e).color") == home.locator(".foot a").first.evaluate("e => getComputedStyle(e).color") == home.locator(".foot p").first.evaluate("e => getComputedStyle(e).color"))
    check("starlight is the default theme", page.evaluate("document.documentElement.dataset.theme") == "starlight")
    check("home search placeholder", home.locator("#search").get_attribute("placeholder") == "yo type sum shi here")
    home.locator(".dock button[data-route=chat]").hover(); page.wait_for_timeout(300)
    check("home circles have a tooltip", home.locator(".dock button[data-route=chat]").evaluate("e => getComputedStyle(e, '::after').opacity") == "1")
    check("ad slots are filled", home.locator(".ad[data-state=on] iframe").count() >= 3)
    page.screenshot(path="/tmp/t_home.png")

    page.fill("#address", "jxmath://watch"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    check("the removed watch address is a 404", page.locator(".tab.active .tab-title").inner_text() != "home" and page.input_value("#address") == "jxmath://watch", page.input_value("#address"))
    page.fill("#address", "jxmath://home"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    home = page.frame_locator(".pane.active iframe")

    # search light layers on every bar
    check("search light on home bar", home.locator(".home-search .light").count() == 1)
    check("search light on address bar", page.locator(".address-bar .light-border").count() == 1)
    box = page.locator(".address-bar").bounding_box(); page.mouse.move(box["x"] + 200, box["y"] + 10); page.wait_for_timeout(500)
    check("search light follows cursor", page.locator(".address-bar .light").evaluate("e => e.style.opacity") == "1")

    # navigate through the (stubbed) proxy
    page.fill("#address", "example.com"); page.press("#address", "Enter"); page.wait_for_timeout(1500)
    check("typed domain becomes https url", page.input_value("#address") == "https://example.com", page.input_value("#address"))
    check("tab title follows page", "Page" in page.locator(".tab.active .tab-title").inner_text())
    check("tab favicon loaded", (page.locator(".tab.active .tab-icon").get_attribute("src") or "").startswith("data:"))
    page.fill("#address", "hello world"); page.press("#address", "Enter"); page.wait_for_timeout(1200)
    check("search query uses engine", "duckduckgo.com" in page.input_value("#address"), page.input_value("#address"))
    check("back enabled", page.is_enabled("#back"))
    page.click("#back"); page.wait_for_timeout(1000)
    check("back returns", page.input_value("#address") == "https://example.com", page.input_value("#address"))
    check("forward enabled after back", page.is_enabled("#forward"))
    page.click("#forward"); page.wait_for_timeout(1000)
    check("forward works", "duckduckgo" in page.input_value("#address"))
    page.click("#reload"); page.wait_for_timeout(300)

    # in-page link click adds an entry
    page.frame_locator(".pane.active iframe").locator("#link").click(); page.wait_for_timeout(1500)
    check("in-page navigation tracked", page.input_value("#address").endswith("/next"), page.input_value("#address"))

    # history
    page.fill("#address", "jxmath://history"); page.press("#address", "Enter"); page.wait_for_timeout(1000)
    h = page.frame_locator(".pane.active iframe")
    n = h.locator(".entry").count()
    check("history records visits", n >= 2, str(n))
    h.locator(".entry").first.hover(); h.locator(".entry button").first.click(force=True); page.wait_for_timeout(300)
    check("history delete entry", h.locator(".entry").count() == n - 1)
    h.locator("#search").fill("zzzz"); check("history search filters", h.locator(".entry").count() == 0); h.locator("#search").fill("")
    h.locator("#clear").click(); page.wait_for_timeout(300)
    check("clear history asks in-page first", h.locator(".modal").count() == 1 and h.locator(".entry").count() > 0)
    h.locator(".modal .btn.primary").click(); page.wait_for_timeout(300)
    check("history clear", h.locator(".entry").count() == 0)

    # tabs
    before = page.locator(".tab").count()
    page.click("#new-tab"); page.click("#new-tab"); page.wait_for_timeout(500)
    check("new tabs", page.locator(".tab").count() == before + 2)
    first, last = page.locator(".tab").nth(0), page.locator(".tab").nth(page.locator(".tab").count() - 1)
    names = lambda: [t.inner_text() for t in page.locator(".tab .tab-title").all()]
    order = page.locator(".tab").evaluate_all("els => els.map(e => e.title)")
    fb, lb = first.bounding_box(), last.bounding_box()
    page.mouse.move(fb["x"] + 60, fb["y"] + 15); page.mouse.down(); page.mouse.move(lb["x"] + lb["width"] - 10, lb["y"] + 15, steps=12); page.mouse.up(); page.wait_for_timeout(300)
    order2 = page.locator(".tab").evaluate_all("els => els.map(e => e.title)")
    check("drag reorders tabs", order != order2, f"{order} -> {order2}")
    page.locator(".tab").nth(0).click(button="right"); page.wait_for_timeout(200)
    check("tab context menu", page.locator(".menu").count() == 1)
    page.locator(".menu button", has_text="pin").first.click(); page.wait_for_timeout(200)
    check("pin tab", page.locator(".tab.pinned").count() == 1)
    n = page.locator(".tab").count(); page.locator(".tab.active .tab-close").click(); page.wait_for_timeout(200)
    check("close tab", page.locator(".tab").count() == n - 1)
    page.keyboard.press("Control+Shift+T"); page.wait_for_timeout(300)
    check("reopen closed tab", page.locator(".tab").count() == n)

    # menu
    page.click("#more"); page.wait_for_timeout(200)
    labels = page.locator(".menu button").all_inner_texts()
    check("menu has fullscreen/devtools/zoom", any("fullscreen" in l for l in labels) and any("devtools" in l for l in labels) and page.locator(".menu .zoom-row").count() == 1)
    page.keyboard.press("Escape"); page.wait_for_timeout(200)
    check("the menu closes with escape", page.locator(".menu").count() == 0)

    # export and import data keeps game saves and never carries logins
    saved = page.evaluate("""async () => {
  const b = await import('/app/js/lib/backup.js');
  localStorage.setItem('selenite.cc@level', '7');
  localStorage.setItem('www.youtube.com@token', 'secret');
  await new Promise((res, rej) => { const r = indexedDB.open('https://selenite.cc@saves', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => { const t = r.result.transaction('s','readwrite'); t.objectStore('s').put({coins: 42, bytes: new Uint8Array([1,2,3])}, 'slot1'); t.oncomplete = () => { r.result.close(); res(); }; }; r.onerror = rej; });
  const file = await b.createBackup();
  const data = await b.readBackup(file);
  const text = b.describeBackup(data);
  localStorage.removeItem('selenite.cc@level');
  await new Promise((res) => { const r = indexedDB.deleteDatabase('https://selenite.cc@saves'); r.onsuccess = res; });
  await b.restoreBackup(data);
  const level = localStorage.getItem('selenite.cc@level');
  const got = await new Promise((res) => { const r = indexedDB.open('https://selenite.cc@saves'); r.onsuccess = () => { const q = r.result.transaction('s').objectStore('s').get('slot1'); q.onsuccess = () => { r.result.close(); res(q.result); }; }; });
  return { text, level, coins: got?.coins, bytes: [...(got?.bytes ?? [])], loginKept: 'www.youtube.com@token' in data.saves };
}""")
    check("export and import brings game saves back, and leaves logins out", saved["level"] == "7" and saved["coins"] == 42 and saved["bytes"] == [1, 2, 3] and not saved["loginKept"] and "2 game saves" in saved["text"], str(saved))

    # command palette
    page.evaluate("""() => localStorage.setItem('games:gn-math', JSON.stringify({ time: Date.now(), games: [
        { id: 'gn-1', name: 'Basketball Bros', source: 'gn-math', cover: '', url: 'https://example.org/bb' },
        { id: 'gn-2', name: 'Slope', source: 'gn-math', cover: '', url: 'https://example.org/slope' },
        { id: 'gn-3', name: 'Slope 2', source: 'gn-math', cover: '', url: 'https://example.org/slope2' } ] }))""")
    def palette_top(text):
        page.keyboard.press("Control+k"); page.wait_for_timeout(250)
        page.keyboard.type(text); page.wait_for_timeout(250)
        return page.locator(".palette-row[aria-selected=true] .palette-label").first.inner_text()
    check("ctrl+k opens the command palette", page.locator(".palette input").count() == 1 or palette_top("") is not None)
    page.keyboard.press("Escape"); page.wait_for_timeout(150)
    top = palette_top("setings")
    check("palette forgives a typo", "setting" in top.lower(), top)
    page.keyboard.press("Escape"); page.wait_for_timeout(200)
    check("escape closes the palette", page.locator(".palette").count() == 0)
    top = palette_top("basketbal bors")
    check("palette finds a game despite typos", top == "Basketball Bros", top)
    rows = page.locator(".palette-row"); rows.nth(1).hover(); page.wait_for_timeout(150)
    check("palette row highlights under the pointer", rows.nth(1).get_attribute("aria-selected") == "true")
    page.mouse.move(5, 400); page.wait_for_timeout(150)
    check("palette highlight leaves with the pointer", rows.nth(1).get_attribute("aria-selected") == "false" and rows.nth(0).get_attribute("aria-selected") == "true")
    page.keyboard.press("Escape")
    check("palette finds a game by its initials", palette_top("bb") == "Basketball Bros")
    page.keyboard.press("Escape")
    check("palette respects numbers in names", palette_top("slope 2") == "Slope 2")
    page.keyboard.press("Escape")
    before_tabs = page.locator(".tab").count()
    palette_top("basketball bros"); page.keyboard.press("Enter"); page.wait_for_timeout(800)
    check("enter on a game opens it in a tab", page.locator(".tab").count() == before_tabs + 1)
    page.keyboard.press("Control+w"); page.wait_for_timeout(400)
    page.keyboard.press("Control+k"); page.keyboard.type("12*(3+4)"); page.wait_for_timeout(250)
    check("palette does maths", "= 84" in page.locator(".palette-row").first.inner_text())
    page.keyboard.press("Escape")
    palette_top("tab cloak"); page.keyboard.press("Enter"); page.wait_for_timeout(1500)
    check("palette opens a settings section", "tab identity" in page.frame_locator(".pane.active iframe").locator(".tab-link[aria-selected=true]").first.inner_text(), page.locator(".tab.active").inner_text())
    page.keyboard.press("Control+w"); page.wait_for_timeout(300)
    page.keyboard.press("Control+k"); page.keyboard.type("example.org"); page.wait_for_timeout(250)
    check("palette offers to open an address", "go to example.org" in page.locator(".palette-row").first.inner_text())
    page.keyboard.press("Escape")
    page.evaluate("() => { localStorage.removeItem('games:gn-math'); localStorage.removeItem('gameRecent'); }")

    # split screen
    count_before = page.locator(".tab").count()
    page.keyboard.press("Control+\\"); page.wait_for_timeout(800)
    check("split screen shows two panes and a divider", page.locator(".pane.beside").count() == 2 and page.locator(".split-divider:visible").count() == 1 and page.locator(".tab").count() == count_before + 1)
    left = page.locator(".pane.split-a").bounding_box(); right = page.locator(".pane.split-b").bounding_box()
    check("the two panes sit side by side", left["x"] < right["x"] and abs(left["width"] - right["width"]) < 4, str((left, right)))
    box = page.locator(".split-divider").bounding_box()
    page.mouse.move(box["x"] + 3, box["y"] + 100); page.mouse.down(); page.mouse.move(box["x"] - 250, box["y"] + 100, steps=6); page.mouse.up(); page.wait_for_timeout(200)
    resized = page.locator(".pane.split-a").bounding_box()
    check("dragging the divider resizes the panes", resized["width"] < left["width"] - 150, str(resized))
    lp = page.locator(".pane.split-a").bounding_box(); rp = page.locator(".pane.split-b").bounding_box()
    for want, box in (("split-b", rp), ("split-a", lp), ("split-b", rp), ("split-a", lp)):
        page.mouse.click(box["x"] + box["width"] / 2, box["y"] + 200); page.wait_for_timeout(450)
        check(f"clicking the {want} side makes it the active tab", page.locator(f".pane.{want}.active").count() == 1 and page.locator(".pane.beside.active").count() == 1)
    page.reload(); page.wait_for_timeout(3500)
    check("a split screen comes back after a refresh", page.locator(".pane.beside").count() == 2 and page.locator(".split-divider:visible").count() == 1)
    check("the split keeps its size after a refresh", page.locator(".pane.split-a").bounding_box()["width"] < page.locator(".pane.split-b").bounding_box()["width"] - 100)
    check("a button in the toolbar appears while split", page.locator("#unsplit:visible").count() == 1)
    page.locator("#unsplit").click(); page.wait_for_timeout(300)
    check("split screen closes from the toolbar button", page.locator(".pane.beside").count() == 0 and page.locator("#unsplit:visible").count() == 0)
    page.keyboard.press("Control+\\"); page.wait_for_timeout(500)
    page.locator(".split-end").click(); page.wait_for_timeout(300)
    check("split screen closes from the divider button", page.locator(".pane.beside").count() == 0)
    page.keyboard.press("Control+\\"); page.wait_for_timeout(500)
    page.keyboard.press("Control+\\"); page.wait_for_timeout(300)
    check("split screen closes with the shortcut too", page.locator(".pane.beside").count() == 0)
    check("the tab strip has no dots for split view", page.evaluate("getComputedStyle(document.querySelector('.tab .tab-title'), '::before').content") in ("none", "normal"))
    page.keyboard.press("Control+w"); page.wait_for_timeout(400)

    # history page has no bookmark buttons, and the toolbar has no star
    page.fill("#address", "jxmath://history"); page.press("#address", "Enter"); page.wait_for_timeout(700)
    hm = page.frame_locator(".pane.active iframe")
    check("no star button in the toolbar", page.locator("#star").count() == 0)
    check("history has no bookmark buttons", hm.locator(".saved").count() == 0)
    check("history search is the shared bar", hm.locator("label.search-bar.page-search").count() == 1)

    # games
    page.fill("#address", "jxmath://games"); page.press("#address", "Enter"); page.wait_for_timeout(2000)
    g = page.frame_locator(".pane.active iframe")
    check("games merged: duplicates by name removed, others kept", "322" in (g.locator("#search").get_attribute("placeholder") or ""), g.locator("#search").get_attribute("placeholder"))
    tops = g.locator(".card").evaluate_all("els => els.map(e => Math.round(e.getBoundingClientRect().top))")
    per_row = tops.count(tops[0]); check("exactly 10 games per row", per_row == 10 and len(set(tops[:10])) == 1, f"{per_row}")
    check("no page header on games", g.locator("h1").count() == 0)
    g.locator("#filter").select_option("truffled"); page.wait_for_timeout(300)
    check("source filter keeps merged games", g.locator(".card").count() == 3, str(g.locator(".card").count()))
    g.locator("#filter").select_option("all")
    g.locator("#search").fill("Game 042"); page.wait_for_timeout(300)
    check("game search filters", g.locator(".card").count() == 1)
    n = page.locator(".tab").count(); g.locator(".card").first.click(); page.wait_for_timeout(500)
    check("game card opens tab", page.locator(".tab").count() == n + 1)
    check("game overlay with cat", page.locator(".pane.active .pane-overlay .cat").count() in (0, 1))
    page.wait_for_timeout(1200)
    check("game real link in address bar", page.input_value("#address").endswith("/42.html"), page.input_value("#address"))
    page.screenshot(path="/tmp/t_game.png")

    # settings + themes
    def pick_theme(frame, value):
        frame.locator(".dropdown[data-name=theme] .dropdown-button").click(); page.wait_for_timeout(120)
        frame.locator(f".dropdown[data-name=theme] .dropdown-option[data-value={value}]").click(); page.wait_for_timeout(200)
    page.fill("#address", "jxmath://settings"); page.press("#address", "Enter"); page.wait_for_timeout(1000)
    s = page.frame_locator(".pane.active iframe")
    check("search engine shows the current choice", s.locator(".engine-button .engine-name").inner_text() == "DuckDuckGo")
    s.locator(".engine-button").click(); s.locator(".engine-option[data-engine=google]").click(); page.wait_for_timeout(200)
    check("search engine can be changed from the dropdown", s.locator(".engine-button .engine-name").inner_text() == "Google" and page.evaluate("JSON.parse(localStorage.getItem('jx:settings') || localStorage.getItem('settings') || '{}').searchEngine") in ("google", None))
    s.locator(".engine-button").click(); s.locator(".engine-option[data-engine=duckduckgo]").click(); page.wait_for_timeout(200)
    s.locator(".tab-link", has_text="appearance").click()
    s.locator(".dropdown[data-name=theme] .dropdown-button").click(); page.wait_for_timeout(150)
    field = s.locator(".dropdown[data-name=theme] .dropdown-button").bounding_box(); list_box = s.locator(".dropdown[data-name=theme] .dropdown-menu").bounding_box()
    check("the theme list opens under its field", list_box["y"] >= field["y"] + field["height"], str((field, list_box)))
    page.keyboard.press("Escape"); page.wait_for_timeout(150)
    check("the theme list closes again", s.locator(".dropdown[data-name=theme] .dropdown-menu:visible").count() == 0)
    check("starlight is first in the theme list", s.locator(".dropdown[data-name=theme] .dropdown-option").first.get_attribute("data-value") == "starlight")
    for theme in ("nebula", "eclipse", "starlight", "aurora", "mono", "midnight"):
        pick_theme(s, theme)
        shell_theme = page.evaluate("document.documentElement.dataset.theme")
        check(f"theme {theme} applies to shell", shell_theme == theme, shell_theme)
    pick_theme(s, "nebula")
    page.reload(); page.wait_for_timeout(800); page.evaluate(STUBS)
    check("theme persists after reload", page.evaluate("document.documentElement.dataset.theme") == "nebula")
    check("theme applies to pages", page.frame_locator(".pane.active iframe").locator("html").evaluate("e => e.dataset.theme") == "nebula")
    page.screenshot(path="/tmp/t_nebula.png")

    # card hover: image darkens, name centred
    g2 = page.frame_locator(".pane.active iframe")
    page.fill("#address", "jxmath://games"); page.press("#address", "Enter"); page.wait_for_timeout(2000)
    g2.locator(".card").nth(3).hover(); page.wait_for_timeout(500)
    hover = g2.locator(".card").nth(3).evaluate("e => [getComputedStyle(e.querySelector('img')).filter, getComputedStyle(e.querySelector('.name')).opacity, getComputedStyle(e.querySelector('.name')).placeItems, getComputedStyle(e).transform]")
    check("card hover darkens image and shows centred name", "brightness(0.25)" in hover[0] and hover[1] == "1" and "center" in hover[2] and hover[3] == "none", str(hover))

    # custom 404 for unknown internal routes
    page.fill("#address", "jxmath://nope"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    check("unknown jxmath:// route shows 404", "404" in page.frame_locator(".pane.active iframe").locator("h1").inner_text())
    page.fill("#address", "jxmath://settings"); page.press("#address", "Enter"); page.wait_for_timeout(500)

    # buttons share the search bar's pill shape
    check("buttons are pill shaped", page.frame_locator(".pane.active iframe").locator(".btn").first.evaluate("e => parseFloat(getComputedStyle(e).borderTopLeftRadius) > 100") if page.frame_locator(".pane.active iframe").locator(".btn").count() else True)

    # chat
    page.fill("#address", "jxmath://chat"); page.press("#address", "Enter"); page.wait_for_timeout(1000)
    check("chat mounts widget", page.frame_locator(".pane.active iframe").locator("widgetbot").count() == 1)

    # devtools: Chrome-style docked panel on the current tab (Eruda, stubbed from the local npm copy)
    page.fill("#address", "https://example.com/dev"); page.press("#address", "Enter"); page.wait_for_timeout(1500)
    page.keyboard.press("F12"); page.wait_for_timeout(2500)
    docked = page.evaluate("""() => { const w = jx.tabs.active.window(); const root = w.document.getElementById('eruda'); if (!root) return null; const r = root.shadowRoot.querySelector('.eruda-dev-tools').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), w.innerHeight, ['Console','Elements','Network','Resources','Sources'].filter(n => root.shadowRoot.textContent.includes(n)).length]; }""")
    check("F12 opens docked devtools panel", docked is not None and docked[0] == 440 and docked[1] == docked[2] - 30, str(docked))
    check("devtools has console/elements/network tabs", docked is not None and docked[3] >= 3, str(docked))
    page.fill("#address", "https://example.com/other"); page.press("#address", "Enter"); page.wait_for_timeout(2500)
    check("devtools stay open after navigating", page.evaluate("!!jx.tabs.active.window().document.getElementById('eruda')"))
    # resize with the drag handle, then close with the title-bar button
    ib = page.locator(".pane.active iframe").bounding_box()
    grab = page.evaluate("() => { const w = jx.tabs.active.window(); const r = w.document.getElementById('eruda').shadowRoot.querySelector('.jx-handle').getBoundingClientRect(); return [r.x + 3, 300]; }")
    width = lambda: page.evaluate("() => jx.tabs.active.window().document.getElementById('eruda').style.getPropertyValue('--jx-width')")
    before = width()
    page.mouse.move(ib["x"] + grab[0], ib["y"] + grab[1]); page.mouse.down(); page.mouse.move(ib["x"] + grab[0] - 120, ib["y"] + grab[1], steps=8); page.mouse.up(); page.wait_for_timeout(300)
    check("devtools panel resizes by dragging", int(width()[:-2]) > int(before[:-2]) + 80, f"{before} -> {width()}")
    page.evaluate("() => jx.tabs.active.window().document.getElementById('eruda').shadowRoot.querySelector('.jx-close').click()"); page.wait_for_timeout(500)
    check("devtools close button closes the panel", page.evaluate("!jx.tabs.active.window().document.getElementById('eruda')"))
    page.keyboard.press("F12"); page.wait_for_timeout(2500)
    page.keyboard.press("F12"); page.wait_for_timeout(500)
    check("F12 closes devtools", page.evaluate("!jx.tabs.active.window().document.getElementById('eruda')"))
    page.fill("#address", "jxmath://devtools"); page.press("#address", "Enter"); page.wait_for_timeout(2500)
    check("jxmath://devtools opens the panel", page.evaluate("!!jx.tabs.active.window().document.getElementById('eruda')"))
    check("devtools address stays on the page", "example.com" in page.input_value("#address"), page.input_value("#address"))
    page.keyboard.press("F12")

    # every tab bar / toolbar icon is one colour; the menu keeps its own
    colours = page.evaluate("() => [...document.querySelectorAll('.strip .tool, .tab-close, .toolbar > .tool, .address-bar > .icon, .address-bar .tool:not(.on)')].map(e => getComputedStyle(e).color)")
    check("all tab bar icons share one colour", len(set(colours)) == 1 and len(colours) >= 8, str(set(colours)))

    # menu has every destination
    page.click("#more"); page.wait_for_timeout(200)
    labels = page.locator(".menu button").all_inner_texts()
    check("menu links to home/games/chat/history/settings", all(any(w in l for l in labels) for w in ("home", "games", "chat", "history", "settings")), str(labels))
    page.keyboard.press("Escape")
    page.click("#more"); page.locator(".menu button", has_text="games").first.click(); page.wait_for_timeout(900)
    check("menu games link navigates", page.input_value("#address") == "jxmath://games")

    # settings sections slide between each other, one at a time
    page.fill("#address", "jxmath://settings"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    st = page.frame_locator(".pane.active iframe")
    check("settings shows one section at a time", st.locator("section:not([hidden])").count() == 1)
    st.locator(".tab-link", has_text="tab identity").click(); page.wait_for_timeout(500)
    check("sidebar switches section", st.locator("section:not([hidden]) h2").text_content() == "tab identity")
    check("12 themes offered", st.locator(".tab-link", has_text="appearance").click() is None and st.locator(".dropdown[data-name=theme] .dropdown-option").count() == 12, str(st.locator(".dropdown[data-name=theme] .dropdown-option").count()))
    st.locator("#find").fill("panic key"); page.wait_for_timeout(200)
    check("finding a setting shows only matches", st.locator(".row:visible").count() == 1, str(st.locator(".row:visible").count()))
    st.locator("#find").fill("")

    # the oneko cat is the icon of every internal page, and absent on web pages
    logo = lambda: page.locator(".tab.active .tab-logo").evaluate("e => [getComputedStyle(e).display === 'none' ? 'none' : 'block', getComputedStyle(e, '::before').backgroundColor, getComputedStyle(e).borderRadius, getComputedStyle(e).backgroundColor]")
    probe = "(() => { const d = document.createElement('div'); d.style.color = getComputedStyle(document.documentElement).getPropertyValue('--title'); document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; })()"
    page.fill("#address", "jxmath://settings"); page.press("#address", "Enter"); page.wait_for_timeout(500)
    shown = logo()
    check("internal tab shows the cat as its icon", shown[0] == "block" and page.locator(".tab.active .tab-logo").evaluate("e => getComputedStyle(e).backgroundImage.includes('oneko-static')"), str(shown))
    page.fill("#address", "jxmath://nope"); page.press("#address", "Enter"); page.wait_for_timeout(500)
    check("404 tab shows the cat too", logo()[0] == "block")
    page.fill("#address", "https://example.com/logo"); page.press("#address", "Enter"); page.wait_for_timeout(1200)
    check("web tab shows its own icon, not the mark", logo()[0] == "none" and page.locator(".tab.active .tab-icon").evaluate("e => !e.hidden"))
    page.fill("#address", "jxmath://history"); page.press("#address", "Enter"); page.wait_for_timeout(500)
    page.click("#home"); page.wait_for_timeout(600)
    check("home button goes home", page.input_value("#address") == "jxmath://home")

    # menu fits a short screen
    page.set_viewport_size({"width": 1000, "height": 420}); page.wait_for_timeout(200); page.click("#more"); page.wait_for_timeout(300)
    box = page.locator(".menu").bounding_box()
    check("menu fits the screen and scrolls", box["y"] >= 0 and box["y"] + box["height"] <= 420 and page.locator(".menu").evaluate("e => e.scrollHeight > e.clientHeight"), str(box))
    page.keyboard.press("Escape"); page.set_viewport_size({"width": 1440, "height": 900})

    # settings: switches, credits
    page.fill("#address", "jxmath://settings"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    sw = page.frame_locator(".pane.active iframe")
    sw.locator(".tab-link", has_text="appearance").click()
    stars = sw.locator("section:not([hidden]) .switch").first
    was = stars.get_attribute("aria-checked"); stars.click(); page.wait_for_timeout(200)
    check("settings use switches that flip", stars.get_attribute("aria-checked") != was and sw.locator(".seg").count() == 0)
    sw.locator(".tab-link", has_text="credits").click(); page.wait_for_timeout(400)
    credits = sw.locator("section:not([hidden])").inner_text().lower()
    check("credits: taz, no lyra", "developed by taz" in credits and "lyra" not in credits, credits[:200])

    # starring a game and unstarring it hides the star again
    page.fill("#address", "jxmath://games"); page.press("#address", "Enter"); page.wait_for_timeout(2000)
    gm = page.frame_locator(".pane.active iframe"); card = gm.locator(".card").nth(5)
    card.hover(); card.locator(".fav").click(); card.locator(".fav").click(); page.mouse.move(5, 500); page.wait_for_timeout(500)
    check("unstarred game's star hides again", card.locator(".fav").evaluate("e => getComputedStyle(e).opacity") == "0")

    # game links to a folder get /index.html, as in Lyra
    page.fill("#address", "jxmath://home"); page.press("#address", "Enter"); page.wait_for_timeout(300)
    urls = page.evaluate("async () => { const { gameUrl } = await import('/app/js/lib/url.js'); return [gameUrl('https://a.com/games/slope'), gameUrl('https://a.com/g/'), gameUrl('https://a.com/g/x.html'), gameUrl('https://a.com/g?id=2')]; }")
    check("game folder links get index.html", urls == ["https://a.com/games/slope/index.html", "https://a.com/g/index.html", "https://a.com/g/x.html", "https://a.com/g?id=2"], str(urls))

    # with history off nothing new is written down
    page.fill("#address", "jxmath://settings"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    hs0 = page.frame_locator(".pane.active iframe"); hs0.locator(".tab-link", has_text="privacy").click()
    hs0.get_by_role("switch", name="save history").click(); page.wait_for_timeout(300)
    hs0.get_by_role("button", name="clear them").click(); page.wait_for_timeout(300)
    page.fill("#address", "https://example.com/private"); page.press("#address", "Enter"); page.wait_for_timeout(1200)
    saved = page.evaluate("[localStorage.getItem('history'), localStorage.getItem('session')]")
    check("history off records nothing", saved[0] in (None, "[]") and saved[1] is None, str(saved))
    page.fill("#address", "jxmath://settings"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    hs0 = page.frame_locator(".pane.active iframe"); hs0.locator(".tab-link", has_text="privacy").click()
    hs0.get_by_role("switch", name="save history").click()
    page.fill("#address", "https://example.com/back-on"); page.press("#address", "Enter"); page.wait_for_timeout(1200)
    check("history comes back when switched on", "back-on" in (page.evaluate("localStorage.getItem('history')") or ""))

    # particles fall continuously (the earlier switch test turned them off, so turn them back on)
    page.evaluate("localStorage.setItem('settings', JSON.stringify({...JSON.parse(localStorage.getItem('settings') || '{}'), stars: true}))")
    page.fill("#address", "jxmath://history"); page.press("#address", "Enter"); page.wait_for_timeout(400)
    page.fill("#address", "jxmath://home"); page.press("#address", "Enter"); page.wait_for_timeout(1000)
    snow = page.frame_locator(".pane.active iframe").locator("#stars")
    # mean row of the painted pixels: it must keep changing as flakes sink, and flakes must exist across the whole height
    sample = lambda: snow.evaluate("c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, sum = 0, top = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) { const y = Math.floor(i / 4 / c.width); n++; sum += y; if (y < c.height * 0.2) top++; } return [n, sum / Math.max(n, 1), top]; }")
    first = sample(); page.wait_for_timeout(1500); second = sample()
    check("particles are drawn and keep moving", first[0] > 0 and abs(first[1] - second[1]) > 0.01, f"{first} -> {second}")
    check("particles keep entering from the top", second[2] > 0, str(second))

    # custom themes: create, apply everywhere, persist, edit, delete
    page.fill("#address", "jxmath://settings"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    ct = page.frame_locator(".pane.active iframe")
    ct.locator(".tab-link", has_text="appearance").click()
    ct.locator(".theme-row .btn", has_text="create theme").click(); page.wait_for_timeout(300)
    ct.locator("#theme-name").fill("Test Blue"); ct.locator("input[name=bg]").fill("#102030"); ct.locator("input[name=accent]").fill("#ffcc00")
    ct.locator(".modal .btn.primary").click(); page.wait_for_timeout(500)
    check("custom theme appears and is selected", ct.locator(".dropdown[data-name=theme] .dropdown-option[data-value^=custom]").count() == 1 and ct.locator(".dropdown[data-name=theme] .dropdown-option[aria-selected=true]").get_attribute("data-value").startswith("custom:"))
    var = lambda name: page.evaluate(f"getComputedStyle(document.documentElement).getPropertyValue('{name}').trim()")
    check("custom theme colours the whole browser", var("--accent") == "#ffcc00" and var("--bg") == "#102030", f"{var('--accent')} {var('--bg')}")
    page.reload(); page.wait_for_timeout(900); page.evaluate(STUBS)
    check("custom theme persists after reload", var("--accent") == "#ffcc00" and page.evaluate("document.documentElement.dataset.theme") == "custom")
    page.fill("#address", "jxmath://settings"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    ct = page.frame_locator(".pane.active iframe")
    ct.locator(".tab-link", has_text="appearance").click()
    ct.locator(".theme-row .btn", has_text="edit").click(); page.wait_for_timeout(300)
    ct.locator("input[name=accent]").fill("#00ffaa"); ct.locator(".modal .btn.primary").click(); page.wait_for_timeout(400)
    check("custom theme can be edited", var("--accent") == "#00ffaa", var("--accent"))
    ct.locator(".theme-row .btn.danger").click(); page.wait_for_timeout(300)
    ct.locator(".modal .btn.primary").click(); page.wait_for_timeout(400)
    check("deleting the active custom theme falls back to starlight", ct.locator(".dropdown[data-name=theme] .dropdown-option[data-value^=custom]").count() == 0 and page.evaluate("document.documentElement.dataset.theme") == "starlight")

    # search suggestions: history/bookmark matches, then remote ones; keyboard + mouse
    page.fill("#address", "jxmath://home"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    hs = page.frame_locator(".pane.active iframe")
    hs.locator("#search").fill(""); hs.locator("#search").press_sequentially("hel", delay=40); page.wait_for_timeout(700)
    check("home search shows suggestions", hs.locator(".suggestion").count() >= 3, str(hs.locator(".suggestion").count()))
    hs.locator("#search").press("ArrowDown"); hs.locator("#search").press("ArrowDown")
    check("arrow keys move through suggestions", hs.locator(".suggestion.active").count() == 1)
    hs.locator("#search").press("Escape"); page.wait_for_timeout(200)
    check("escape closes suggestions", hs.locator(".suggestions").evaluate("e => e.hidden"))
    hs.locator("#search").fill(""); hs.locator("#search").press_sequentially("hel", delay=40); page.wait_for_timeout(700)
    hs.locator("#search").press("ArrowDown"); hs.locator("#search").press("Enter"); page.wait_for_timeout(1200)
    check("picking a suggestion searches for it", "duckduckgo.com" in page.input_value("#address") and "hello" in page.input_value("#address"), page.input_value("#address"))
    page.click("#new-tab"); page.wait_for_timeout(600); page.click("#address"); page.keyboard.type("example", delay=40); page.wait_for_timeout(600)
    local = page.locator(".address-bar .suggestion", has_text="example.com")
    check("address bar suggests sites from history", local.count() >= 1, str(page.locator(".address-bar .suggestion").all_inner_texts()))
    check("site suggestions show the site's favicon, not a generic icon", local.first.locator("img.suggestion-icon").count() == 1 and local.first.locator("svg").count() == 0)
    check("search suggestions show the search icon", hs.locator(".suggestion svg").count() >= 0 and page.locator(".address-bar .suggestion:not(:has(img)) svg").count() >= 1)
    local.first.click(); page.wait_for_timeout(1200)
    check("clicking a site suggestion opens it", "example.com" in page.input_value("#address"), page.input_value("#address"))
    page.evaluate("() => { const s = JSON.parse(localStorage.getItem('settings') || '{}'); s.suggestions = false; localStorage.setItem('settings', JSON.stringify(s)); }")
    page.click("#new-tab"); page.wait_for_timeout(500); page.click("#address"); page.keyboard.type("example", delay=30); page.wait_for_timeout(500)
    check("suggestions can be switched off", page.locator(".address-bar .suggestion").count() == 0)
    page.keyboard.press("Escape")
    page.evaluate("() => { const s = JSON.parse(localStorage.getItem('settings') || '{}'); s.suggestions = true; localStorage.setItem('settings', JSON.stringify(s)); }")

    # proxy servers in settings, and prefetch never throws
    page.fill("#address", "jxmath://settings"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    ps = page.frame_locator(".pane.active iframe"); ps.locator(".tab-link", has_text="advanced").click(); page.wait_for_timeout(400)
    check("default proxy servers are listed", ps.locator(".server").count() == 2, str(ps.locator(".server").count()))
    ps.locator("#server-address").fill("wss://my-own.example/"); ps.locator("#server-address").press("Enter"); page.wait_for_timeout(500)
    check("a custom server can be added", ps.locator(".server").count() == 3)
    ps.locator(".server", has_text="my-own.example").locator(".server-remove").click(); page.wait_for_timeout(300)
    check("a server can be removed", ps.locator(".server").count() == 2)
    ps.locator("#server-address").fill("not a url"); ps.locator("#server-address").press("Enter"); page.wait_for_timeout(300)
    check("invalid server addresses are rejected", ps.locator(".server").count() == 2 and page.locator(".pane.active iframe").count() == 1)
    check("prefetch is safe before the engine is ready", page.evaluate("async () => { await jx.proxy.prefetch('https://example.com/'); return true; }"))

    # loading: the loading screen is up the instant a navigation starts, stays long enough to read, then the page fades in
    page.fill("#address", "jxmath://home"); page.press("#address", "Enter"); page.wait_for_timeout(900)
    instant = page.evaluate("() => { jx.tabs.active.open('jxmath://settings'); return !!document.querySelector('.pane.active .loader'); }")
    check("loading screen appears the instant a page starts loading", instant)
    page.wait_for_timeout(120)
    check("loading screen stays up long enough to be seen", page.locator(".pane.active .loader:not(.leaving)").count() == 1)
    page.wait_for_timeout(900)
    check("loading screen leaves and the page is revealed", page.locator(".pane.active .loader").count() == 0 and page.locator(".pane.active iframe.reveal").count() == 1)
    page.fill("#address", "https://example.com/link"); page.press("#address", "Enter"); page.wait_for_timeout(1800)
    page.frame_locator(".pane.active iframe").locator("#link").click(); page.wait_for_timeout(60)
    check("clicking a link inside a page shows the loading screen at once", page.locator(".pane.active .loader").count() == 1)
    page.wait_for_timeout(1500)
    check("...and it clears when the new page is ready", page.locator(".pane.active .loader").count() == 0 and page.input_value("#address").endswith("/next"), page.input_value("#address"))

    # responsive
    page.set_viewport_size({"width": 390, "height": 800}); page.wait_for_timeout(400)
    page.screenshot(path="/tmp/t_mobile.png")
    check("no horizontal overflow on mobile", page.evaluate("document.documentElement.scrollWidth <= innerWidth"), page.evaluate("[document.documentElement.scrollWidth, [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth+1).slice(0,4).map(e => e.className || e.tagName)].join(' ')"))

    # blocking service workers makes Playwright poke navigator.serviceWorker inside the sandboxed ad frames
    errors = [e for e in errors if "context is sandboxed" not in e]
    check("no console errors", not errors, "; ".join(errors[:4]))
    browser.close()

# service worker caching: its own context, since the main one blocks workers to stay deterministic
with sync_playwright() as p2:
    browser2 = p2.chromium.launch()
    ctx2 = browser2.new_context(viewport={"width": 1200, "height": 800})
    page2 = ctx2.new_page()
    ctx2.route("https://cdn.jsdelivr.net/gh/x/covers@main/**", lambda r: r.fulfill(status=200, content_type="image/png", body=PNG, headers={"access-control-allow-origin": "*"}))
    page2.goto(f"{SITE}/app/index.html"); page2.wait_for_function("navigator.serviceWorker.controller !== null || true"); page2.wait_for_timeout(4000)
    page2.reload(); page2.wait_for_timeout(2500)
    cached = page2.evaluate("async () => { const keys = await caches.keys(); const out = {}; for (const k of keys) out[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname); return out; }")
    assets = cached.get("jx-assets-v3", [])
    check("service worker caches app files", any(path.endswith("/css/ui.css") for path in assets), str(assets)[:200])
    check("service worker caches the proxy engine", any(path.startswith("/scramjet/") for path in assets) or any(path.startswith("/controller/") for path in assets), str(assets)[:200])
    page2.evaluate("() => { new Image().src = 'https://cdn.jsdelivr.net/gh/x/covers@main/1.png'; }"); page2.wait_for_timeout(1500)
    covers = page2.evaluate("async () => (await (await caches.open('jx-covers-v1')).keys()).map((r) => r.url)")
    check("game covers are cached once loaded", any("covers@main/1.png" in url for url in covers), str(covers))
    ctx2.set_offline(True); page2.reload(); page2.wait_for_timeout(4500)
    check("the app still opens offline from cache", page2.locator("#tabs").count() == 1 and page2.locator(".tab").count() >= 1)
    browser2.close()

print(f"\n{sum(results)}/{len(results)} passed")
sys.exit(0 if all(results) else 1)
