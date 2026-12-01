// Zero-dependency local HTTP + HTTPS LAN server for Prototype C webcam/mic & phone-cam streaming.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createLanExhibit} from './lan-exhibit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
 '.html': 'text/html; charset=utf-8',
 '.js': 'text/javascript; charset=utf-8',
 '.mjs': 'text/javascript; charset=utf-8',
 '.css': 'text/css; charset=utf-8',
 '.json': 'application/json; charset=utf-8',
 '.glb': 'model/gltf-binary',
 '.png': 'image/png',
 '.jpg': 'image/jpeg',
 '.md': 'text/markdown; charset=utf-8'
};

function detectLanIp() {
 const interfaces = os.networkInterfaces();
 const candidates = [];
 for (const [name, entries] of Object.entries(interfaces)) {
  for (const entry of entries || []) {
   if (entry.family !== 'IPv4' || entry.internal) continue;
   const ip = entry.address;
   if (ip.startsWith('198.18.') || ip.startsWith('169.254.')) continue;
   let score = 0;
   if (/wlan|wi-?fi|wireless/i.test(name)) score += 100;
   if (/vethernet|wsl|hyper-v|vmware|virtual/i.test(name)) score -= 100;
   if (ip.startsWith('192.168.') || ip.startsWith('10.')) score += 20;
   candidates.push({ip, name, score});
  }
 }
 candidates.sort((a, b) => b.score - a.score);
 return candidates[0]?.ip || '127.0.0.1';
}

function derLen(len) {
 if (len < 128) return Buffer.from([len]);
 const bytes = [];
 let n = len;
 while (n > 0) { bytes.unshift(n & 0xff); n >>= 8; }
 return Buffer.from([0x80 | bytes.length, ...bytes]);
}
function derTag(tag, content) {
 return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}
function derSeq(...items) { return derTag(0x30, Buffer.concat(items)); }
function derSet(...items) { return derTag(0x31, Buffer.concat(items)); }
function derInt(buf) {
 const b = (buf[0] & 0x80) ? Buffer.concat([Buffer.from([0]), buf]) : buf;
 return derTag(0x02, b);
}
function utcTime(date) {
 const pad = n => String(n).padStart(2, '0');
 const s = `${String(date.getUTCFullYear()).slice(-2)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
 return derTag(0x17, Buffer.from(s, 'ascii'));
}
function ipv4Bytes(ip) {
 return Buffer.from(ip.split('.').map(x => Number(x) & 0xff));
}

function createSelfSignedCert(lanIp) {
 const {publicKey, privateKey} = crypto.generateKeyPairSync('rsa', {modulusLength: 2048});
 const spkiDer = publicKey.export({type: 'spki', format: 'der'});
 const keyPem = privateKey.export({type: 'pkcs8', format: 'pem'});

 const sha256RsaOid = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b, 0x05, 0x00]);
 const sigAlg = derTag(0x30, sha256RsaOid);
 const cnOid = Buffer.from([0x06, 0x03, 0x55, 0x04, 0x03]);
 const name = derSeq(derSet(derSeq(cnOid, derTag(0x0c, Buffer.from(lanIp, 'utf8')))));
 const serial = crypto.randomBytes(8);
 serial[0] &= 0x7f;

 const now = new Date(Date.now() - 60000);
 const exp = new Date(Date.now() + 14 * 86400 * 1000);
 const sanOid = Buffer.from([0x06, 0x03, 0x55, 0x1d, 0x11]);
 const sanEntries = [
  derTag(0x82, Buffer.from('localhost', 'ascii')),
  derTag(0x87, ipv4Bytes('127.0.0.1')),
  ...(lanIp !== '127.0.0.1' ? [derTag(0x87, ipv4Bytes(lanIp))] : [])
 ];
 const sanExt = derSeq(sanOid, derTag(0x04, derSeq(...sanEntries)));
 const extWrap = derTag(0xa3, derSeq(sanExt));

 const tbs = derSeq(
  derTag(0xa0, derInt(Buffer.from([0x02]))),
  derInt(serial),
  sigAlg,
  name,
  derSeq(utcTime(now), utcTime(exp)),
  name,
  spkiDer,
  extWrap
 );
 const sig = crypto.sign('sha256', tbs, privateKey);
 const certDer = derSeq(tbs, sigAlg, derTag(0x03, Buffer.concat([Buffer.from([0]), sig])));
 const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
 const certPem = `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
 return {key: keyPem, cert: certPem};
}

function ensureTlsCredentials(lanIp) {
 const dir = path.join(os.tmpdir(), 'ucug1505-prototype-c-lan-cert');
 fs.mkdirSync(dir, {recursive: true});
 const keyPath = path.join(dir, 'key.pem');
 const certPath = path.join(dir, 'cert.pem');
 const ipPath = path.join(dir, 'ip.txt');
 const existingIp = fs.existsSync(ipPath) ? fs.readFileSync(ipPath, 'utf8').trim() : '';
 if (existingIp !== lanIp || !fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
  const pair = createSelfSignedCert(lanIp);
  fs.writeFileSync(keyPath, pair.key);
  fs.writeFileSync(certPath, pair.cert);
  fs.writeFileSync(ipPath, lanIp);
 }
 return {key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath)};
}

let latestFrame = null;
let lastFrameAt = 0;
const lanIp = detectLanIp();
const sharedWorld=createLanExhibit(path.join(process.env.UCUG_LAN_DATA||path.join(os.tmpdir(),'ucug1505-prototype-c-lan'),'world.json'));
process.once('exit',()=>sharedWorld.close());

function handleRequest(req, res) {
 let url,urlPath;
 try{
  url=new URL(req.url||'/',(req.socket.encrypted?'https://':'http://')+req.headers.host);
  urlPath=decodeURIComponent(url.pathname);
 }catch{res.writeHead(400);res.end();return;}
 if(sharedWorld.handle(req,res,url))return;
 res.setHeader('Access-Control-Allow-Origin', '*');
 res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
 res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
 if (req.method === 'OPTIONS') {
  res.writeHead(204);
  res.end();
  return;
 }

 if (urlPath === '/api/frame' && req.method === 'POST') {
  const chunks = [];
  let size = 0;
  req.on('data', chunk => {
   size += chunk.length;
   if (size <= 2 * 1024 * 1024) chunks.push(chunk);
  });
  req.on('end', () => {
   if (size > 0 && size <= 2 * 1024 * 1024) {
    latestFrame = Buffer.concat(chunks);
    lastFrameAt = Date.now();
   }
   res.writeHead(204);
   res.end();
  });
  return;
 }

 if (urlPath === '/api/frame.jpg' && req.method === 'GET') {
  if (!latestFrame) {
   res.writeHead(204);
   res.end();
   return;
  }
  const etag = `"${lastFrameAt}"`;
  if (req.headers['if-none-match'] === etag) {
   res.writeHead(304, {ETag: etag, 'Cache-Control': 'no-store'});
   res.end();
   return;
  }
  res.writeHead(200, {
   'Content-Type': 'image/jpeg',
   ETag: etag,
   'Cache-Control': 'no-store, no-cache, must-revalidate',
   'Content-Length': latestFrame.length
  });
  res.end(latestFrame);
  return;
 }

 if (urlPath === '/api/status' && req.method === 'GET') {
  const ageMs = lastFrameAt ? Date.now() - lastFrameAt : Infinity;
  res.writeHead(200, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify({connected: ageMs < 3500, ageMs: Number.isFinite(ageMs) ? ageMs : null, lanIp,sharedWorld:true}));
  return;
 }

 const rel = /^\/(?:control\/?|display\/?)?$/.test(urlPath) ? 'living-world.html' : urlPath.replace(/^\/+/, '');
 const full = path.resolve(root, rel);
 if (!full.startsWith(root+path.sep) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
  res.writeHead(404);
  res.end('Not Found');
  return;
 }
 const ext = path.extname(full);
 res.writeHead(200, {'Content-Type': MIME[ext] || 'application/octet-stream'});
 if(req.method==='HEAD'){res.end();return;}
 fs.createReadStream(full).pipe(res);
}

function listenWithFallback(server, host, startPort, maxTries = 15) {
 return new Promise((resolve, reject) => {
  let port = startPort;
  const tryListen = () => {
   server.once('error', err => {
    if (err.code === 'EADDRINUSE' && port < startPort + maxTries) {
     port++;
     tryListen();
    } else reject(err);
   });
   server.listen(port, host, () => resolve(port));
  };
  tryListen();
 });
}

const httpServer = http.createServer(handleRequest);
const httpPort = await listenWithFallback(httpServer, '0.0.0.0', Number(process.env.UCUG_LAN_PORT)||4173);

let httpsPort = null;
const tls = ensureTlsCredentials(lanIp);
if (tls) {
 const httpsServer = https.createServer(tls, handleRequest);
 httpsPort = await listenWithFallback(httpsServer, '0.0.0.0', httpPort+1);
}

console.log('');
console.log('=== Prototype C 局域网桌面服务已启动 ===');
console.log(`局域网经营台    http://${lanIp}:${httpPort}/control`);
console.log(`局域网展示页    http://${lanIp}:${httpPort}/display`);
if (httpsPort) {
 console.log(`2. 手机端打开摄像头: https://${lanIp}:${httpsPort}/phone-cam.html`);
 console.log('   （手机首次打开会提示证书不安全，点「高级 → 继续前往」即可调用摄像头）');
} else {
 console.log(`2. 手机端备用地址:   http://${lanIp}:${httpPort}/phone-cam.html (未找到 OpenSSL，仅拍照补传可用)`);
}
console.log('');
