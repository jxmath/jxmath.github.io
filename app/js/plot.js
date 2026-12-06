// The home hero: axes, a slowly flowing curve, and a point that follows the cursor along it.
// One small canvas, one rAF loop; it sleeps when the tab is hidden or the plot is off screen.
(() => {
    const canvas = document.getElementById("plot");
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const root = document.documentElement;

    const UNITS = 12;      // visible x range is 0..12
    const PAD_LEFT = 30;
    const PAD_Y = 22;
    const Y_RANGE = 2.2;   // visible y range is -2.2..2.2

    let width = 0;
    let height = 0;
    let dpr = 1;
    let phase = 0;
    let reveal = reduceMotion.matches ? 1 : 0;
    let frame = 0;
    let last = 0;
    let visible = true;
    let pointerX = null;   // x in canvas pixels, null while the cursor is outside the page
    let markerX = 0;
    let readout = { x: 0, y: 0 };
    const colors = {};

    const readColors = () => {
        const style = getComputedStyle(root);
        for (const name of ["accent", "text", "muted", "line", "surface"]) colors[name] = style.getPropertyValue(`--${name}`).trim();
    };

    const f = (x) => Math.sin(0.85 * x + phase) + 0.5 * Math.sin(2.1 * x - phase * 0.7);
    const toPx = (x) => PAD_LEFT + (x / UNITS) * (width - PAD_LEFT - 8);
    const fromPx = (px) => ((px - PAD_LEFT) / (width - PAD_LEFT - 8)) * UNITS;
    const yPx = (y) => height / 2 - (y / Y_RANGE) * (height / 2 - PAD_Y);

    function resize() {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = canvas.clientWidth;
        height = canvas.clientHeight;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawAxes() {
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.muted;
        ctx.fillStyle = colors.muted;
        ctx.font = '500 11px "Instrument Sans", system-ui, sans-serif';
        ctx.globalAlpha = 0.5;

        ctx.beginPath();
        ctx.moveTo(PAD_LEFT, 6);
        ctx.lineTo(PAD_LEFT, height - 6);
        ctx.moveTo(PAD_LEFT, height / 2);
        ctx.lineTo(width, height / 2);
        ctx.stroke();

        ctx.beginPath();
        for (let x = 1; x <= UNITS; x++) {
            ctx.moveTo(toPx(x), height / 2 - 4);
            ctx.lineTo(toPx(x), height / 2 + 4);
        }
        for (const y of [-2, -1, 1, 2]) {
            ctx.moveTo(PAD_LEFT - 4, yPx(y));
            ctx.lineTo(PAD_LEFT + 4, yPx(y));
        }
        ctx.stroke();

        ctx.globalAlpha = 0.75;
        ctx.textAlign = "center";
        for (let x = 2; x <= UNITS; x += 2) ctx.fillText(String(x), toPx(x), height / 2 + 20);
        ctx.textAlign = "right";
        for (const y of [-2, -1, 1, 2]) ctx.fillText(String(y), PAD_LEFT - 9, yPx(y) + 4);
        ctx.globalAlpha = 1;
    }

    function drawCurve(limit) {
        const steps = Math.max(2, Math.round(width / 5));
        const end = limit * UNITS;
        const trace = () => {
            ctx.beginPath();
            for (let i = 0; i <= steps; i++) {
                const x = (i / steps) * end;
                const px = toPx(x);
                const py = yPx(f(x));
                if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
        };
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.strokeStyle = colors.accent;
        trace();
        ctx.globalAlpha = 0.16;
        ctx.lineWidth = 9;
        ctx.stroke();
        trace();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3;
        ctx.stroke();
    }

    function drawMarker(x) {
        const px = toPx(x);
        const py = yPx(f(x));

        ctx.setLineDash([3, 5]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.muted;
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, height / 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        ctx.fillStyle = colors.accent;
        ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.arc(px, py, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(px, py, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = colors.surface;
        ctx.stroke();

        // coordinate readout, kept inside the canvas and clear of the curve
        const label = `x = ${x.toFixed(2)}   y = ${f(x).toFixed(2)}`;
        ctx.font = '600 12px "Instrument Sans", system-ui, sans-serif';
        const boxW = ctx.measureText(label).width + 20;
        const boxH = 26;
        const above = py > height / 2;
        const bx = Math.min(Math.max(px - boxW / 2, PAD_LEFT + 4), width - boxW - 2);
        const by = above ? py - boxH - 16 : py + 16;
        ctx.fillStyle = colors.surface;
        ctx.strokeStyle = colors.line;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, Math.min(Math.max(by, 2), height - boxH - 2), boxW, boxH, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = colors.text;
        ctx.textAlign = "left";
        ctx.fillText(label, bx + 10, Math.min(Math.max(by, 2), height - boxH - 2) + 17);
    }

    function draw(time) {
        const dt = Math.min((time - last) / 1000, 0.05);
        last = time;
        if (!reduceMotion.matches) {
            phase += dt * 0.28;
            reveal = Math.min(1, reveal + dt / 1.5);
        }

        // ease the reveal, then let the point follow the cursor (or wander when there is none)
        const shown = 1 - Math.pow(1 - reveal, 3);
        const wander = UNITS * (0.5 + 0.38 * Math.sin(time / 2600));
        const target = reveal < 1 ? shown * UNITS : pointerX === null ? wander : Math.min(Math.max(fromPx(pointerX), 0), UNITS);
        markerX += (target - markerX) * (reveal < 1 ? 1 : 0.14);

        ctx.clearRect(0, 0, width, height);
        drawAxes();
        drawCurve(shown);
        drawMarker(Math.min(markerX, shown * UNITS));
    }

    function loop(time) {
        frame = requestAnimationFrame(loop);
        draw(time);
    }

    function start() {
        cancelAnimationFrame(frame);
        frame = 0;
        if (document.hidden || !visible) return;
        last = performance.now();
        if (reduceMotion.matches) draw(last); else frame = requestAnimationFrame(loop);
    }

    window.addEventListener("pointermove", (event) => {
        pointerX = event.clientX - canvas.getBoundingClientRect().left;
        if (reduceMotion.matches) start();
    }, { passive: true });
    document.addEventListener("pointerleave", () => { pointerX = null; });
    document.addEventListener("visibilitychange", start);
    document.addEventListener("settingsChanged", () => { readColors(); start(); });
    window.addEventListener("resize", () => { resize(); start(); });
    new IntersectionObserver((entries) => { visible = entries[0].isIntersecting; start(); }).observe(canvas);

    readColors();
    resize();
    start();
})();
