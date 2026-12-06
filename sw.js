// Routes proxied requests to the page-side Scramjet controller. Everything else passes through.
importScripts("/controller/controller.sw.js");

addEventListener("fetch", (event) => {
    if ($scramjetController.shouldRoute(event)) {
        event.respondWith($scramjetController.route(event));
    }
});
