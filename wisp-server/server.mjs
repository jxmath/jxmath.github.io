// Your own Wisp server. Filters block the shared ones because everyone uses them; one on your own
// address isn't on any list. Deploy this folder to any Node host, then paste the wss:// address into
// settings, advanced, servers.
import http from "node:http";
import { server as wisp } from "@mercuryworkshop/wisp-js/server";

const web = http.createServer((request, response) => {
    // hosts ping the page to see if the app is alive
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("ok");
});
web.on("upgrade", (request, socket, head) => wisp.routeRequest(request, socket, head));
web.listen(process.env.PORT || 6001, () => console.log(`wisp server on ${web.address().port}`));
