// Standalone server: starts first, connects storage, then serves the app and API.
// Usage: npm run build && npm start
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { handler } from "./server/handler.js";
import { localStore } from "./server/local.js";
import { mongoStore } from "./server/mongo.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const dist = join(root, "dist");
const env = process.env;
const port = Number(env.PORT) || 3000;
const zone = env.VENUE_TIME_ZONE || "Europe/London";
const useMongo = Boolean(env.MONGODB_URI);

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

async function serveStatic(req, res) {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = normalize(join(dist, path));
  if (!file.startsWith(dist)) return void ((res.statusCode = 403), res.end());
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
  } catch {
    file = join(dist, "index.html"); // SPA fallback
  }
  try {
    const body = await readFile(file);
    res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream");
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end("Not found. Run `npm run build` first.");
  }
}

async function start() {
  // 1. Connect storage before accepting requests.
  let store;
  if (useMongo) {
    store = mongoStore(env);
    await store.read(); // fails fast if MongoDB is unreachable
    console.log("Connected to MongoDB.");
  } else {
    store = localStore(join(root, ".runner-local"));
    console.log("No MONGODB_URI set: using local storage in .runner-local/");
  }

  // 2. Wire the API and the frontend.
  const api = handler(() => store, zone, useMongo ? "live" : "local");
  const server = createServer((req, res) => {
    if (req.url.startsWith("/api/workspace")) return api(req, res);
    return serveStatic(req, res);
  });

  // 3. Start listening.
  server.listen(port, () => console.log(`Runner running at http://localhost:${port}`));
}

start().catch((error) => {
  console.error("Server failed to start:", error.message);
  process.exit(1);
});
