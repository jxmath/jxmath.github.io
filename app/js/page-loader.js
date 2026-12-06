// Lifts the load cover once the fonts are in (or after a short timeout, whichever comes first).
(() => {
    const root = document.documentElement;
    let finished = false;

    const finish = () => {
        if (finished) return;
        finished = true;
        requestAnimationFrame(() => root.classList.add("page-ready"));
    };

    setTimeout(finish, 900);
    if (document.fonts?.ready) document.fonts.ready.then(finish);
    else finish();
})();
