import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 4180);
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.md':'text/markdown; charset=utf-8', '.svg':'image/svg+xml', '.wav':'audio/wav', '.wasm':'application/wasm', '.bcmap':'application/octet-stream' };
http.createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { 'Allow':'GET, HEAD' }); res.end(); return; }
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    let name = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const target = path.resolve(root, `.${name}`);
    if (!target.startsWith(root + path.sep) && target !== path.join(root, 'index.html')) throw new Error('Invalid path');
    const info = await stat(target);
    if (!info.isFile()) throw new Error('Not found');
    const bytes = await readFile(target);
    res.writeHead(200, { 'Content-Type': types[path.extname(target)] || 'application/octet-stream', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch {
    res.writeHead(404, { 'Content-Type':'text/plain; charset=utf-8' }); res.end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`HSG English Arena: http://127.0.0.1:${port}`)).on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Start with PORT=4181 npm start (PowerShell: $env:PORT='4181'; npm start).` : error.message);
  process.exitCode = 1;
});
