/* Lightweight concurrent static server for local browser validation. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const port = Number(process.argv[2] || 4173);
const root = path.resolve(__dirname, '..');
const mime = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.sqlite': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm'
};

http.createServer((request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405, { Allow: 'GET, HEAD' }); response.end(); return; }
  const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^[/\\]+/, '');
  const filePath = path.resolve(root, relative);
  if (!filePath.startsWith(`${root}${path.sep}`)) { response.writeHead(403); response.end('Forbidden'); return; }
  fs.stat(filePath, (error, stat) => {
    if (error || !stat.isFile()) { response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); response.end('Not found'); return; }
    response.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Length': stat.size, 'Content-Type': mime[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
    if (request.method === 'HEAD') { response.end(); return; }
    fs.createReadStream(filePath).on('error', () => { if (!response.headersSent) response.writeHead(500); response.end(); }).pipe(response);
  });
}).listen(port, '127.0.0.1', () => console.log(`Cloud school local server: http://127.0.0.1:${port}/`));
