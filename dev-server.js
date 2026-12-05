import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import bookingsHandler from "./api/bookings.js";

function loadLocalEnvironment() {
  for (const filename of [".env.local", ".env"]) {
    let contents;
    try {
      contents = readFileSync(filename, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }

    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || match[1] in process.env) continue;
      const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
      process.env[match[1]] = value;
    }
  }
}

async function readJsonBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64 * 1024) {
      const error = new Error("Request body is too large.");
      error.statusCode = 413;
      throw error;
    }
  }
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const publicFiles = new Map([
  ["index.html", "text/html; charset=utf-8"],
  ["admin.html", "text/html; charset=utf-8"],
  ["styles.css", "text/css; charset=utf-8"],
  ["script.js", "text/javascript; charset=utf-8"],
  ["admin.js", "text/javascript; charset=utf-8"],
]);

async function handleApi(req, res) {
  try {
    if (req.method === "POST" || req.method === "PATCH") req.body = await readJsonBody(req);
    res.status = (status) => {
      res.statusCode = status;
      return res;
    };
    res.json = (body) => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(body));
      return res;
    };
    await bookingsHandler(req, res);
    if (!res.writableEnded) sendJson(res, res.statusCode || 204, {});
  } catch (error) {
    sendJson(res, error.statusCode || 500, { error: error.statusCode ? error.message : "Internal server error." });
  }
}

loadLocalEnvironment();
const port = Number(process.env.PORT || 3000);
const server = createServer((req, res) => {
  if (new URL(req.url, "http://localhost").pathname === "/api/bookings") {
    void handleApi(req, res);
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end("Method not allowed");
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400).end("Bad request");
    return;
  }
  const filename = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const contentType = publicFiles.get(filename);
  if (!contentType) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
    return;
  }
  try {
    const content = readFileSync(resolve(filename));
    res.writeHead(200, { "Content-Type": contentType });
    res.end(req.method === "HEAD" ? undefined : content);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Local app running at http://localhost:${port}`);
});
