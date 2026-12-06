// Drifting background particles. One canvas, one rAF loop, no per-frame allocation.
// Stops entirely when the setting is off, the tab is hidden, or reduced motion is requested.
(() => {
    const root = document.documentElement;
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const canvas = document.createElement("canvas");
    canvas.id = "fx";
    canvas.setAttribute("aria-hidden", "true");
    // inline on purpose: if a cached stylesheet is older than this script, the canvas still can't enter page flow
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none";
    document.body.prepend(canvas);
    const ctx = canvas.getContext("2d", { alpha: true });

    let particles = [];
    let width = 0;
    let height = 0;
    let dpr = 1;
    let color = "#ffffff";
    let frame = 0;
    let last = 0;
    const pointer = { x: -9999, y: -9999 };

    const enabled = () => root.dataset.fx !== "off";

    function readColor() {
        color = getComputedStyle(root).getPropertyValue("--particle").trim() || "#ffffff";
    }

    function spawn(initial) {
        const size = 0.8 + Math.random() * 1.9;
        return {
            x: Math.random() * width,
            y: initial ? Math.random() * height : height + 10,
            r: size,
            // bigger particles read as closer, so they drift a little faster
            vx: (Math.random() - 0.5) * 14 * (size / 2),
            vy: -(6 + Math.random() * 16) * (size / 2),
            a: 0.18 + Math.random() * 0.5,
            phase: Math.random() * Math.PI * 2,
        };
    }

    function resize() {
        dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const target = Math.max(24, Math.min(80, Math.round((width * height) / 22000)));
        while (particles.length < target) particles.push(spawn(true));
        particles.length = Math.min(particles.length, target);
    }

    function draw(time) {
        frame = requestAnimationFrame(draw);
        const dt = Math.min((time - last) / 1000, 0.05);
        last = time;
        ctx.clearRect(0, 0, width, height);

        for (let i = 0; i < particles.length; i++) {
            const p = particles[i];
            p.phase += dt * 0.6;
            p.x += (p.vx + Math.sin(p.phase) * 5) * dt;
            p.y += p.vy * dt;

            // gently push away from the cursor
            const dx = p.x - pointer.x;
            const dy = p.y - pointer.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < 14400 && d2 > 1) {
                const d = Math.sqrt(d2);
                const push = (1 - d / 120) * 60 * dt;
                p.x += (dx / d) * push;
                p.y += (dy / d) * push;
            }

            if (p.y < -10 || p.x < -10 || p.x > width + 10) {
                particles[i] = spawn(false);
                if (particles[i].x < 0) particles[i].x = 0;
                continue;
            }

            ctx.globalAlpha = p.a;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    function drawStatic() {
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = color;
        for (const p of particles) {
            ctx.globalAlpha = p.a;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    function stop() {
        cancelAnimationFrame(frame);
        frame = 0;
    }

    function sync() {
        stop();
        if (!enabled() || document.hidden) return;
        readColor();
        if (reduceMotion.matches) {
            drawStatic();
            return;
        }
        last = performance.now();
        frame = requestAnimationFrame(draw);
    }

    let resizeTimer = 0;
    window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { resize(); if (reduceMotion.matches) drawStatic(); }, 150);
    });
    window.addEventListener("pointermove", (event) => {
        pointer.x = event.clientX;
        pointer.y = event.clientY;
    }, { passive: true });
    document.addEventListener("pointerleave", () => { pointer.x = pointer.y = -9999; });
    document.addEventListener("visibilitychange", sync);
    document.addEventListener("settingsChanged", () => setTimeout(sync, 0));

    resize();
    sync();
})();
