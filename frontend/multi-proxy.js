/**
 * Multi-frontend reverse proxy.
 * Single entry on :3000 (preview URL), routes by URL prefix.
 *
 *   /m      → Expo web (mobile app)        localhost:3001
 *   /admin  → Admin panel (Vite)            localhost:3003
 *   /       → Public landing (Vite web-app) localhost:3002
 *
 * /api/* is handled by the platform ingress directly → FastAPI :8001.
 * Supports WebSockets (HMR for Vite, Metro WS for Expo).
 */
const http = require('http');
const httpProxy = require('http-proxy');

const TARGETS = [
  { prefix: '/m', target: 'http://localhost:3001', strip: true },
  { prefix: '/admin', target: 'http://localhost:3003', strip: false },
];
const DEFAULT_TARGET = { target: 'http://localhost:3002', strip: false };
const PORT = 3000;

const proxy = httpProxy.createProxyServer({
  changeOrigin: true,
  ws: true,
  xfwd: true,
});

proxy.on('error', (err, req, res) => {
  console.error('[proxy] error on', req && req.url, '→', err.message);
  if (res && res.writeHead && !res.headersSent) {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('Bad gateway: ' + err.message);
  }
});

function pickRoute(url) {
  for (const r of TARGETS) {
    if (url === r.prefix || url.startsWith(r.prefix + '/') || url.startsWith(r.prefix + '?')) {
      return r;
    }
  }
  return DEFAULT_TARGET;
}

function rewriteUrl(req, route) {
  if (!route.strip) return;
  const original = req.url;
  // Strip the prefix; ensure leading slash remains.
  const stripped = original.slice(route.prefix.length) || '/';
  req.url = stripped.startsWith('/') ? stripped : '/' + stripped;
}

const server = http.createServer((req, res) => {
  const route = pickRoute(req.url || '/');
  rewriteUrl(req, route);
  proxy.web(req, res, { target: route.target });
});

server.on('upgrade', (req, socket, head) => {
  const route = pickRoute(req.url || '/');
  rewriteUrl(req, route);
  proxy.ws(req, socket, head, { target: route.target });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[multi-proxy] listening on :${PORT}`);
  console.log(`[multi-proxy]   /        → ${DEFAULT_TARGET.target}  (web-app)`);
  console.log(`[multi-proxy]   /m/*     → http://localhost:3001  (Expo, prefix stripped)`);
  console.log(`[multi-proxy]   /admin/* → http://localhost:3003  (admin)`);
});
