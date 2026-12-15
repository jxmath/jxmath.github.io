// The front page is a small math practice site. Crawlers and automated browsers stay on it;
// everyone else is sent to the app. Add ?stay to the address to look at it yourself.
(() => {
    const botPattern = /bot|crawl|spider|slurp|lighthouse|headless|preview|scan|filter/i;
    const isBot = navigator.webdriver || botPattern.test(navigator.userAgent) || !navigator.language;
    if (!isBot && !new URLSearchParams(location.search).has("stay")) return location.replace("app/");

    const $ = (id) => document.getElementById(id);
    const int = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
    const pick = (list) => list[int(0, list.length - 1)];
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);

    // each topic returns [question, answer, hint]
    const TOPICS = {
        arithmetic() {
            const a = int(12, 99), b = int(3, 19), op = pick(["+", "-", "×"]);
            return [`${a} ${op} ${b}`, op === "+" ? a + b : op === "-" ? a - b : a * b, op === "×" ? `split ${b} into tens and ones` : "line up the place values"];
        },
        fractions() {
            const d = int(3, 12), a = int(1, d - 1), b = int(1, d - 1), g = gcd(a + b, d);
            return [`${a}/${d} + ${b}/${d} (as a fraction)`, d / g === 1 ? `${(a + b) / g}` : `${(a + b) / g}/${d / g}`, "add the tops, keep the bottom, then simplify"];
        },
        percents() {
            const p = pick([5, 10, 15, 20, 25, 40, 50, 75]), n = int(2, 30) * 20;
            return [`what is ${p}% of ${n}?`, (p * n) / 100, `10% of ${n} is ${n / 10}`];
        },
        equations() {
            const x = int(-9, 12), m = int(2, 9), b = int(1, 20);
            return [`solve for x: ${m}x + ${b} = ${m * x + b}`, x, `subtract ${b} from both sides first`];
        },
        geometry() {
            const w = int(3, 15), h = int(3, 15);
            return pick([
                [`area of a ${w} by ${h} rectangle`, w * h, "width times height"],
                [`perimeter of a ${w} by ${h} rectangle`, 2 * (w + h), "add all four sides"],
                [`area of a triangle with base ${w * 2} and height ${h}`, w * h, "half of base times height"],
            ]);
        },
    };

    let topic = "arithmetic";
    let current;
    let right = 0, streak = 0;
    try { ({ right = 0, streak = 0 } = JSON.parse(localStorage.getItem("practice")) ?? {}); } catch { /* storage blocked */ }

    const score = () => { $("score").textContent = `${right} right, streak ${streak}`; };
    const next = () => {
        current = TOPICS[topic]();
        $("topic").textContent = topic;
        $("question").textContent = current[0];
        $("answer").value = "";
    };

    for (const name of Object.keys(TOPICS)) {
        const button = Object.assign(document.createElement("button"), { type: "button", textContent: name });
        button.setAttribute("aria-pressed", name === topic);
        button.addEventListener("click", () => {
            topic = name;
            for (const other of $("topics").children) other.setAttribute("aria-pressed", other === button);
            $("feedback").textContent = "";
            next();
        });
        $("topics").append(button);
    }

    $("form").addEventListener("submit", (event) => {
        event.preventDefault();
        const typed = $("answer").value.replace(/\s/g, "");
        if (!typed) return;
        const correct = typeof current[1] === "number" ? Number(typed) === current[1] : typed === current[1];
        right += correct ? 1 : 0;
        streak = correct ? streak + 1 : 0;
        $("feedback").textContent = correct ? "correct" : "not quite, try again";
        try { localStorage.setItem("practice", JSON.stringify({ right, streak })); } catch { /* storage blocked */ }
        score();
        if (correct) next();
    });
    $("hint").addEventListener("click", () => { $("feedback").textContent = current[2]; });
    $("skip").addEventListener("click", () => { $("feedback").textContent = `the answer was ${current[1]}`; streak = 0; score(); next(); });

    // a tiny expression reader, so graphing never needs eval
    function compile(text) {
        const tokens = text.toLowerCase().replace(/\s/g, "").match(/\d+\.?\d*|\.\d+|x|[-+*/^()]|./g) ?? [];
        let at = 0;
        const eat = (token) => tokens[at] === token && (at += 1, true);
        const sum = () => {
            let node = product();
            for (;;) {
                const left = node;
                if (eat("+")) { const r = product(); node = (x) => left(x) + r(x); }
                else if (eat("-")) { const r = product(); node = (x) => left(x) - r(x); }
                else return node;
            }
        };
        const product = () => {
            let node = unary();
            for (;;) {
                const left = node;
                if (eat("*")) { const r = unary(); node = (x) => left(x) * r(x); }
                else if (eat("/")) { const r = unary(); node = (x) => left(x) / r(x); }
                else if (tokens[at] === "x" || tokens[at] === "(") { const r = unary(); node = (x) => left(x) * r(x); }
                else return node;
            }
        };
        const unary = () => (eat("-") ? ((inner) => (x) => -inner(x))(unary()) : power());
        const power = () => {
            const base = atom();
            if (!eat("^")) return base;
            const exponent = unary();
            return (x) => base(x) ** exponent(x);
        };
        const atom = () => {
            if (eat("(")) {
                const inner = sum();
                if (!eat(")")) throw new Error("missing )");
                return inner;
            }
            if (eat("x")) return (x) => x;
            const value = Number(tokens[at]);
            if (tokens[at] === undefined || Number.isNaN(value)) throw new Error("check that equation");
            at += 1;
            return () => value;
        };
        const root = sum();
        if (at < tokens.length) throw new Error("check that equation");
        return root;
    }

    function draw() {
        const canvas = $("graph"), ctx = canvas.getContext("2d");
        const { width, height } = canvas, unit = 32;
        ctx.clearRect(0, 0, width, height);
        ctx.lineWidth = 1;
        for (let px = width / 2 % unit, i = 0; px <= width; px += unit, i += 1) line(ctx, px, 0, px, height, "#262a3a");
        for (let py = height / 2 % unit; py <= height; py += unit) line(ctx, 0, py, width, py, "#262a3a");
        line(ctx, 0, height / 2, width, height / 2, "#848ba6");
        line(ctx, width / 2, 0, width / 2, height, "#848ba6");
        let fn;
        try { fn = compile($("fn").value); } catch (error) { $("graph-note").textContent = error.message; return; }
        $("graph-note").textContent = "one square is 1 unit";
        ctx.beginPath();
        ctx.strokeStyle = "#c4c3f6";
        ctx.lineWidth = 2.5;
        let pen = false;
        for (let px = 0; px <= width; px += 1) {
            const py = height / 2 - fn((px - width / 2) / unit) * unit;
            if (!Number.isFinite(py) || Math.abs(py) > height * 4) { pen = false; continue; }
            pen ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
            pen = true;
        }
        ctx.stroke();
    }
    function line(ctx, x1, y1, x2, y2, color) {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
    }

    $("plot").addEventListener("submit", (event) => { event.preventDefault(); draw(); });
    score();
    next();
    draw();
})();
