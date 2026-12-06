import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
const root = resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const allowed = new Set(["index.html", "config.js", "app.js", "shared.js", "translations.js", "icon.svg"]);
const mime = { ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".svg":"image/svg+xml" };
createServer(async (req, res) => {
  const name = new URL(req.url, "http://localhost").pathname.replace(/^\//, "") || "index.html";
  if (!allowed.has(name)) { res.writeHead(404); res.end(); return; }
  try { const body = await readFile(resolve(root, name)); res.writeHead(200, { "Content-Type":mime[extname(name)], "Cache-Control":"no-store" }); res.end(body); }
  catch { res.writeHead(500); res.end(); }
}).listen(4173, "127.0.0.1", () => console.log("Söile: http://127.0.0.1:4173"));
