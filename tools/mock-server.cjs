// 本機預覽用：提供 docs/ 網頁，並把 /api 接到假的 GAS（跑真正的 Code.gs）。
// 用法：node tools/mock-server.cjs   （預設 http://127.0.0.1:8765，通行碼 test-pass-1234）
// 模擬斷線：開 /__mock/down?on=1，恢復：/__mock/down?on=0
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createGas } = require('./gas-fake.cjs');

const PORT = Number(process.env.PORT || 8765);
const ROOT = path.join(__dirname, '..', 'docs');
const gas = createGas({ passcode: process.env.FAKE_PASSCODE || 'test-pass-1234' });
gas.sandbox.setupSheets();
let down = false;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png'
};

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
  res.end(body);
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/__mock/down') {
    down = url.searchParams.get('on') === '1';
    return send(res, 200, 'text/plain; charset=utf-8', down ? '斷線模擬：開' : '斷線模擬：關');
  }
  if (url.pathname === '/__mock/sheet') {
    const s = gas.sheets.get('紀錄');
    return send(res, 200, 'application/json', JSON.stringify(s ? s.data : []));
  }
  if (url.pathname === '/api') {
    if (down) { req.socket.destroy(); return undefined; }
    if (req.method === 'GET') {
      return send(res, 200, 'application/json', JSON.stringify(gas.get(Object.fromEntries(url.searchParams))));
    }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => send(res, 200, 'application/json', JSON.stringify(gas.post(body))));
    return undefined;
  }
  if (url.pathname === '/config.js') {
    return send(res, 200, TYPES['.js'], "window.VEG_CONFIG = { endpoint: '/api', version: 'local-mock' };");
  }
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    return send(res, 404, 'text/plain; charset=utf-8', 'not found');
  }
  return send(res, 200, TYPES[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
}).listen(PORT, '127.0.0.1', () => {
  console.log('菜價模擬伺服器：http://127.0.0.1:' + PORT);
});
