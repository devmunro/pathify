import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
const root = resolve("dist");
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".ttf": "font/ttf", ".woff": "font/woff", ".woff2": "font/woff2" };
createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const requestedPath = cleanPath === "/" ? "/index.html" : cleanPath;
  const exactCandidate = resolve(root, `.${requestedPath}`);
  const candidate = existsSync(exactCandidate) ? exactCandidate : resolve(root, `.${requestedPath}.html`);
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) { res.writeHead(403).end(); return; }
  if (!existsSync(candidate)) { res.writeHead(404).end("Not found"); return; }
  res.setHeader("Content-Type", mime[extname(candidate)] ?? "application/octet-stream");
  createReadStream(candidate).pipe(res);
}).listen(Number(process.env.PORT ?? 8085), "0.0.0.0", () => console.log(`Pathify ready at http://localhost:${Number(process.env.PORT ?? 8085)}`));
