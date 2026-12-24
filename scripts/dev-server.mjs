import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";
import { createServer } from "node:http";
import { watch, readFile, stat } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const port = Number(process.env.PORT) || 5173;
const clients = new Set();
const mimeTypes = {
  ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8"
};

const tailwind = spawn(process.execPath, [resolve(root, "node_modules/tailwindcss/lib/cli.js"), "-i", "./css/styles.css", "-o", "./css/tailwind.css", "--watch"], {
  cwd: root, stdio: "inherit", windowsHide: true
});

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`).pathname;
  if (pathname === "/__dev_events") {
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    response.write(": live reload connected\n\n");
    clients.add(response);
    request.on("close", () => clients.delete(response));
    return;
  }

  let target;
  try { target = resolve(root, `.${decodeURIComponent(pathname)}`); }
  catch { response.writeHead(400).end("Bad path"); return; }
  if (target !== root && !target.startsWith(root + sep)) { response.writeHead(403).end("Forbidden"); return; }
  try {
    if ((await stat(target)).isDirectory()) target = resolve(target, "index.html");
    let content = await readFile(target);
    const type = mimeTypes[extname(target).toLowerCase()] || "application/octet-stream";
    if (extname(target).toLowerCase() === ".html") {
      const liveReload = `<script>window.__SPLITWISE_DEV__=true;const liveEvents=new EventSource('/__dev_events');liveEvents.onmessage=()=>location.reload()</script>`;
      content = Buffer.from(content.toString("utf8").replace("</body>", `${liveReload}</body>`));
    }
    response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }).end(content);
  } catch { response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found"); }
});

let refreshTimer;
function reloadBrowsers() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    for (const client of clients) client.write("data: refresh\n\n");
  }, 180);
}

const watchers = [];
for (const path of ["index.html", "js", "css", "manifest.json", "service-worker.js"]) {
  watchers.push(watch(resolve(root, path), { recursive: path === "js" || path === "css" }, reloadBrowsers));
}

server.listen(port, "0.0.0.0", () => {
  console.log(`\nSplitwise live preview: http://localhost:${port}`);
  const ips = Object.values(networkInterfaces()).flat().filter(address => address && address.family === "IPv4" && !address.internal).map(address => address.address);
  for (const ip of ips) console.log(`Phone preview (same Wi-Fi): http://${ip}:${port}`);
  console.log("Save an HTML, JS, or CSS file to rebuild styles when needed and refresh connected previews. Ctrl+C stops the server.\n");
});

function stop() {
  watchers.forEach(watcher => watcher.close());
  tailwind.kill();
  server.close(() => process.exit(0));
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
