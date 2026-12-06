(() => {
    const THEMES = [
        { id: "violet", name: "violet", mode: "dark" },
        { id: "midnight", name: "midnight", mode: "dark" },
        { id: "ocean", name: "ocean", mode: "dark" },
        { id: "forest", name: "forest", mode: "dark" },
        { id: "rose", name: "rose", mode: "dark" },
        { id: "ember", name: "ember", mode: "dark" },
        { id: "crimson", name: "crimson", mode: "dark" },
        { id: "slate", name: "slate", mode: "dark" },
        { id: "lavender", name: "lavender", mode: "light" },
        { id: "paper", name: "paper", mode: "light" },
        { id: "frost", name: "frost", mode: "light" },
    ];

    const DEFAULTS = {
        antiClose: false,
        messages: true,
        cursor: true,
        overlay: true,
        deledao: false,
        theme: "violet",
        particles: true,
        grid: true,
        autoBlank: false,
        panicKey: "",
        panicUrl: "https://classroom.google.com",
    };

    const CLOAKS = {
        none: { label: "None", title: "Coursera | Online Courses, Certificates, & Degrees", icon: null },
        google: { label: "Google", title: "Google", icon: "images/cloaks/Google.ico" },
        canvas: { label: "Canvas", title: "Dashboard", icon: "images/cloaks/Canvas.ico" },
        drive: { label: "Google Drive", title: "Home - Google Drive", icon: "images/cloaks/Google Drive.png" },
        wayground: { label: "Wayground", title: "Wayground", icon: "images/cloaks/Wayground.ico" },
        aware: { label: "Aware", title: "Student", icon: "images/cloaks/Aware.png" },
        deltamath: { label: "DeltaMath", title: "DeltaMath Student Application", icon: "images/cloaks/DeltaMath.ico" },
        desmos: { label: "Desmos", title: "Desmos", icon: "images/cloaks/Desmos.ico" },
        legendsoflearning: { label: "Legends of Learning", title: "Awakening", icon: "images/cloaks/Legends of Learning.ico" },
        hac: { label: "Home Access Center", title: "Classwork", icon: "images/cloaks/HAC.ico" },
        gale: { label: "Gale Resources", title: "Resources", icon: "images/cloaks/Gale.ico" },
        britannica: { label: "Britannica", title: "Britannica", icon: "images/cloaks/Britannica.ico" },
        gizmos: { label: "Gizmos", title: "Gizmos", icon: "images/cloaks/Gizmos.png" },
        quill: { label: "Quill", title: "Quill", icon: "images/cloaks/Quill.ico" },
        reflexmath: { label: "Reflex Math", title: "Student App", icon: "images/cloaks/ReflexMath.ico" },
        typingclub: { label: "TypingClub", title: "edclub", icon: "images/cloaks/edclub.png" },
        kahoot: { label: "Kahoot", title: "Kahoot!", icon: "images/cloaks/Kahoot!.ico" },
        blooket: { label: "Blooket", title: "Blooket", icon: "images/cloaks/Blooket.ico" },
        gimkit: { label: "Gimkit", title: "Gimkit", icon: "images/cloaks/Gimkit.png" },
        nearpod: { label: "Nearpod", title: "Nearpod", icon: "images/cloaks/Nearpod.ico" },
        gguhoh: { label: 'GoGuardian "Uh oh!"', title: "Uh oh!", icon: "images/cloaks/BlockedGG.png" },
        ggrestricted: { label: 'GoGuardian "Restricted"', title: "Restricted", icon: "images/cloaks/RestrictedGG.png" },
        contentkeeper: { label: "ContentKeeper", title: "ContentKeeper", icon: "images/cloaks/ContentKeeper.ico" },
        outlook: { label: "Outlook", title: "Outlook", icon: "images/cloaks/Outlook.ico" },
        canva: { label: "Canva", title: "Canva", icon: "images/cloaks/Canva.ico" },
    };

    const readJson = (key, fallback) => {
        try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
    };
    const write = (key, value) => {
        try { localStorage.setItem(key, value); } catch { /* storage blocked */ }
    };
    const $ = (id) => document.getElementById(id);

    const settings = { ...DEFAULTS, ...readJson("settings", {}) };
    const customCloak = { title: "", icon: "", ...readJson("customCloak", {}) };
    let userHasInteracted = false;

    const parseValue = (value) => (value === "true" ? true : value === "false" ? false : value);
    const save = () => write("settings", JSON.stringify(settings));

    // ---------- anti-close ----------

    function guardAgainstClose(event) {
        if (!settings.antiClose || !userHasInteracted) return;
        event.preventDefault();
        event.returnValue = "";
    }
    window.addEventListener("beforeunload", guardAgainstClose);
    ["click", "keydown", "touchstart"].forEach((name) =>
        document.addEventListener(name, () => { userHasInteracted = true; }, { once: true }));

    // ---------- tab cloak ----------

    const cloakFor = (type) => {
        if (type === "custom") return { label: "Custom", title: customCloak.title || "Untitled", icon: customCloak.icon || null };
        return CLOAKS[type];
    };

    function paintPreview(cloak) {
        const icon = $("previewIcon");
        const title = $("previewTitle");
        if (title) title.textContent = cloak.title;
        if (icon) {
            if (cloak.icon) { icon.src = cloak.icon; icon.hidden = false; } else { icon.hidden = true; }
        }
    }

    function paintChips(type) {
        document.querySelectorAll(".chip").forEach((chip) => chip.classList.toggle("active", chip.dataset.cloak === type));
    }

    function setCloak(type) {
        const cloak = cloakFor(type);
        if (!cloak) return;
        document.title = cloak.title;
        document.querySelectorAll("link[rel*='icon']").forEach((link) => link.remove());
        if (cloak.icon) document.head.append(Object.assign(document.createElement("link"), { rel: "icon", href: cloak.icon }));
        write("tabCloak", type);
        paintPreview(cloak);
        paintChips(type);
    }

    const activeCloakType = () => localStorage.getItem("tabCloak") || "none";

    function buildChips(filter = "") {
        const holder = $("chips");
        if (!holder) return;
        const query = filter.trim().toLowerCase();
        holder.replaceChildren();
        const matches = Object.entries(CLOAKS).filter(([, c]) => !query || c.label.toLowerCase().includes(query) || c.title.toLowerCase().includes(query));
        for (const [type, cloak] of matches) {
            const chip = document.createElement("button");
            chip.className = "chip";
            chip.dataset.cloak = type;
            const mark = cloak.icon ? Object.assign(document.createElement("img"), { src: cloak.icon, alt: "", loading: "lazy" }) : Object.assign(document.createElement("i"), { className: "chip-blank" });
            const name = document.createElement("span");
            name.textContent = cloak.label;
            chip.append(mark, name);
            chip.addEventListener("click", () => setCloak(type));
            holder.append(chip);
        }
        if (!matches.length) {
            holder.append(Object.assign(document.createElement("div"), { className: "chips-empty", textContent: "no presets match that." }));
        }
        paintChips(activeCloakType());
    }

    function fileToIcon(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const image = new Image();
            image.onload = () => {
                const canvas = document.createElement("canvas");
                canvas.width = canvas.height = 64;
                canvas.getContext("2d").drawImage(image, 0, 0, 64, 64);
                URL.revokeObjectURL(url);
                resolve(canvas.toDataURL("image/png"));
            };
            image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
            image.src = url;
        });
    }

    function wireCustomCloak() {
        const titleInput = $("customTitle");
        const iconInput = $("customIcon");
        if (!titleInput) return;
        titleInput.value = customCloak.title;
        iconInput.value = customCloak.icon.startsWith("data:") ? "" : customCloak.icon;

        $("iconUpload").addEventListener("click", () => $("iconFile").click());
        $("iconFile").addEventListener("change", async (event) => {
            const file = event.target.files[0];
            if (!file) return;
            try {
                customCloak.icon = await fileToIcon(file);
                iconInput.value = "";
                iconInput.placeholder = `using ${file.name}`;
            } catch { iconInput.placeholder = "couldn't read that image"; }
        });
        $("customApply").addEventListener("click", () => {
            customCloak.title = titleInput.value.trim() || "Untitled";
            const typed = iconInput.value.trim();
            if (typed) customCloak.icon = typed;
            write("customCloak", JSON.stringify(customCloak));
            setCloak("custom");
        });
    }

    // ---------- about:blank ----------

    function launchBlank() {
        const tab = window.open("about:blank", "_blank");
        if (!tab) return null;
        const cloak = cloakFor(activeCloakType()) || CLOAKS.none;
        const doc = tab.document;
        doc.title = cloak.title;
        if (cloak.icon) doc.head.append(Object.assign(doc.createElement("link"), { rel: "icon", href: new URL(cloak.icon, location.href).href }));
        doc.body.style.cssText = `margin:0;overflow:hidden;background:${getComputedStyle(document.body).backgroundColor}`;
        const view = doc.createElement("iframe");
        view.src = new URL("index.html", location.href).href;
        view.allow = "fullscreen; autoplay";
        view.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
        doc.body.append(view);
        return tab;
    }

    const normalizeUrl = (value) => {
        const trimmed = value.trim();
        if (!trimmed) return DEFAULTS.panicUrl;
        return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    };

    // Opens the site in about:blank on the first click, then sends this tab to the panic page.
    function autoLaunch() {
        if (!settings.autoBlank || window.top !== window || !/^https?:$/.test(location.protocol)) return;
        if (sessionStorage.getItem("blankLaunched")) return;
        const go = () => {
            ["click", "keydown"].forEach((name) => document.removeEventListener(name, go, true));
            if (!launchBlank()) return;
            try { sessionStorage.setItem("blankLaunched", "1"); } catch { /* ignore */ }
            location.replace(normalizeUrl(settings.panicUrl));
        };
        ["click", "keydown"].forEach((name) => document.addEventListener(name, go, true));
    }

    // ---------- panic key ----------

    const comboOf = (event) => [
        event.ctrlKey && "Ctrl", event.altKey && "Alt", event.metaKey && "Meta", event.shiftKey && "Shift",
        event.code.replace(/^Key|^Digit/, ""),
    ].filter(Boolean).join("+");

    const isSafeCombo = (event) =>
        event.ctrlKey || event.altKey || event.metaKey || /^F\d{1,2}$/.test(event.code) || event.code === "Backquote" || event.code === "Escape";

    document.addEventListener("keydown", (event) => {
        if (!settings.panicKey || event.repeat || /^(Control|Alt|Shift|Meta)$/.test(event.key)) return;
        if (comboOf(event) !== settings.panicKey) return;
        event.preventDefault();
        const target = normalizeUrl(settings.panicUrl);
        try { window.top.location.replace(target); } catch { location.replace(target); }
    }, true);

    function wirePanic() {
        const keyInput = $("panicKey");
        const urlInput = $("panicUrl");
        if (!keyInput) return;
        keyInput.value = settings.panicKey;
        urlInput.value = settings.panicUrl;

        keyInput.addEventListener("focus", () => { keyInput.classList.add("listening"); keyInput.value = ""; keyInput.placeholder = "press a combo…"; });
        keyInput.addEventListener("blur", () => { keyInput.classList.remove("listening"); keyInput.value = settings.panicKey; keyInput.placeholder = "click, then press a key combo"; });
        keyInput.addEventListener("keydown", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (/^(Control|Alt|Shift|Meta)$/.test(event.key)) return;
            if (!isSafeCombo(event)) { keyInput.value = ""; keyInput.placeholder = "add ctrl or alt, or use an F-key"; return; }
            settings.panicKey = comboOf(event);
            save();
            keyInput.value = settings.panicKey;
            keyInput.blur();
        });
        $("panicClear").addEventListener("click", () => { settings.panicKey = ""; save(); keyInput.value = ""; });
        $("panicSave").addEventListener("click", () => {
            settings.panicUrl = normalizeUrl(urlInput.value);
            urlInput.value = settings.panicUrl;
            save();
        });
    }

    // ---------- theme swatches ----------

    function buildSwatches() {
        const holder = $("swatches");
        if (!holder) return;
        for (const mode of ["dark", "light"]) {
            const group = document.createElement("div");
            group.className = "swatch-group";
            group.innerHTML = `<h4>${mode}</h4><div class="swatch-row"></div>`;
            const row = group.querySelector(".swatch-row");
            for (const theme of THEMES.filter((entry) => entry.mode === mode)) {
                const button = document.createElement("button");
                button.className = "swatch";
                button.dataset.setting = "theme";
                button.dataset.value = theme.id;
                button.setAttribute("aria-label", `${theme.name} theme`);
                button.innerHTML = `
                    <span class="swatch-preview" data-theme="${theme.id}">
                        <span class="sp-bar"><i></i><i></i><i></i></span>
                        <svg class="sp-plot" viewBox="0 0 80 28" preserveAspectRatio="none" aria-hidden="true"><path d="M0 16 C 9 2, 17 2, 25 14 S 41 27, 50 14 S 68 3, 80 12" vector-effect="non-scaling-stroke"/></svg>
                    </span>
                    <span class="swatch-name">${theme.name}</span>
                    <svg class="swatch-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
                row.append(button);
            }
            holder.append(group);
        }
    }

    // ---------- apply ----------

    function apply() {
        const root = document.documentElement;
        if (!THEMES.some((theme) => theme.id === settings.theme)) settings.theme = DEFAULTS.theme;
        root.dataset.theme = settings.theme;
        root.dataset.grid = settings.grid ? "on" : "off";
        root.dataset.fx = settings.particles ? "on" : "off";

        document.body.classList.toggle("custom-cursor", settings.cursor);
        document.body.classList.toggle("hide-overlay", !settings.overlay);

        const message = $("message");
        if (message) message.style.display = settings.messages ? "block" : "none";

        const noise = $("noiseoverlay");
        if (noise) noise.style.opacity = settings.deledao ? "0.6" : "0";

        document.dispatchEvent(new CustomEvent("settingsChanged", { detail: { ...settings } }));
    }

    function paintButtons() {
        document.querySelectorAll("[data-setting]").forEach((button) => {
            button.classList.toggle("active", settings[button.dataset.setting] === parseValue(button.dataset.value));
        });
    }

    buildSwatches();
    document.querySelectorAll("[data-setting]").forEach((button) => {
        button.addEventListener("click", () => {
            settings[button.dataset.setting] = parseValue(button.dataset.value);
            save();
            paintButtons();
            apply();
            if (button.dataset.setting === "autoBlank" && settings.autoBlank) autoLaunch();
        });
    });

    buildChips();
    $("cloakSearch")?.addEventListener("input", (event) => buildChips(event.target.value));
    setCloak(activeCloakType() === "custom" || CLOAKS[activeCloakType()] ? activeCloakType() : "none");
    wireCustomCloak();
    wirePanic();

    $("cloak")?.addEventListener("click", launchBlank);

    const wispInput = $("wispInput");
    if (wispInput) {
        wispInput.value = window.proxy ? window.proxy.wispUrl() : "";
        $("wispSave").addEventListener("click", () => {
            write("wispUrl", wispInput.value.trim() || window.proxy.defaultWisp);
            location.reload();
        });
        $("wispReset").addEventListener("click", () => {
            localStorage.removeItem("wispUrl");
            location.reload();
        });
    }

    paintButtons();
    apply();
    autoLaunch();
})();
