import {UNIT_QUAD, solveHomography, applyHomography, rectifiedToWorld} from 'homography';

const STORAGE_KEY = 'ucug1505-prototype-c-cam-quad-v1';
const LAN_OPTION = '__lan_phone__';
const RECT_W = 96;
const RECT_H = 72;
const DEFAULT_QUAD = [
 {x: 0.18, y: 0.18},
 {x: 0.82, y: 0.18},
 {x: 0.86, y: 0.84},
 {x: 0.14, y: 0.84}
];

function loadSavedQuad() {
 try {
  const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  if (Array.isArray(parsed) && parsed.length === 4 && parsed.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))) {
   return parsed;
  }
 } catch {}
 return DEFAULT_QUAD.map(p => ({...p}));
}

/**
 * Connects a USB/webcam/phone camera stream, calibrates 4 oblique corners of a desk sheet/chair seat,
 * subtracts empty background, and extracts the primary physical object's world footprint.
 */
export function createTangibleCamera({worldWidth, worldDepth, onBlob, onToggleState, onPanelChange, onResetMemory}) {
 const panel = document.getElementById('camera-panel');
 const preview = document.getElementById('cam-preview');
 const maskCanvas = document.getElementById('cam-mask');
 const deviceSelect = document.getElementById('cam-device');
 const startButton = document.getElementById('cam-start');
 const calibrateButton = document.getElementById('cam-calibrate');
 const bgButton = document.getElementById('cam-capture-bg');
 const trackToggle = document.getElementById('cam-track');
 const thresholdInput = document.getElementById('cam-threshold');
 const statusText = document.getElementById('cam-status');
 const closeButton = document.getElementById('cam-close');

 const video = document.createElement('video');
 video.playsInline = true;
 video.muted = true;

 const frameCanvas = document.createElement('canvas');
 frameCanvas.width = 320;
 frameCanvas.height = 240;
 const frameCtx = frameCanvas.getContext('2d', {willReadFrequently: true});

 const previewCtx = preview.getContext('2d');
 const maskCtx = maskCanvas.getContext('2d');
 const rectImage = maskCtx.createImageData(RECT_W, RECT_H);

 let stream = null;
 let lanActive = false;
 let lanTimer = null;
 let lanFetching = false;
 let remoteBitmap = null;
 let frameSeq = 0;
 let lastProcessedSeq = -1;
 let lastEtag = '';
 let quad = loadSavedQuad();
 let H_rectToCam = solveHomography(UNIT_QUAD, quad);
 let rectLut = null;
 let lutWidth = 0;
 let lutHeight = 0;
 let calibratingIndex = -1;
 let bgBuffer = null; // Uint8Array of RGB values (RECT_W * RECT_H * 3)
 const currBuffer = new Uint8Array(RECT_W * RECT_H * 3);
 const fgBuffer = new Uint8Array(RECT_W * RECT_H);
 const visitedBuffer = new Uint8Array(RECT_W * RECT_H);
 const queueBuffer = new Int32Array(RECT_W * RECT_H);
 let tracking = false;
 let sampleTimer = null;

 function setStatus(message) {
  if (statusText) statusText.textContent = message;
 }

 function activeSource() {
  if (lanActive && remoteBitmap) return remoteBitmap;
  if (stream && video.readyState >= 2) return video;
  return null;
 }

 async function refreshDevices() {
  const current = deviceSelect.value;
  let cams = [];
  if (navigator.mediaDevices?.enumerateDevices) {
   try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    cams = devices.filter(d => d.kind === 'videoinput');
   } catch {}
  }
  deviceSelect.innerHTML = '';
  const lanOpt = document.createElement('option');
  lanOpt.value = LAN_OPTION;
  lanOpt.textContent = '手机局域网画面';
  deviceSelect.appendChild(lanOpt);

  cams.forEach((cam, idx) => {
   const opt = document.createElement('option');
   opt.value = cam.deviceId;
   opt.textContent = cam.label || `本机摄像头 ${idx + 1}`;
   deviceSelect.appendChild(opt);
  });

  if (current && [...deviceSelect.options].some(o => o.value === current)) {
   deviceSelect.value = current;
  } else {
   try {
    const res = await fetch('/api/status', {cache: 'no-store'});
    if (res.ok) {
     const info = await res.json();
     if (info.connected) deviceSelect.value = LAN_OPTION;
    }
   } catch {}
  }
 }

 function stopStream() {
  if (sampleTimer) {
   clearInterval(sampleTimer);
   sampleTimer = null;
  }
  if (lanTimer) {
   clearInterval(lanTimer);
   lanTimer = null;
  }
  lanActive = false;
  lanFetching = false;
  if (remoteBitmap) {
   remoteBitmap.close?.();
   remoteBitmap = null;
  }
  if (stream) {
   for (const track of stream.getTracks()) track.stop();
   stream = null;
  }
  tracking = false;
  trackToggle.checked = false;
  onToggleState?.(false);
  startButton.textContent = '开启摄像头';
  bgButton.disabled = true;
  trackToggle.disabled = true;
 }

 function rebuildLut() {
  const sw = frameCanvas.width;
  const sh = frameCanvas.height;
  if (!H_rectToCam || sw < 2 || sh < 2) {
   rectLut = null;
   return;
  }
  const lut = new Int32Array(RECT_W * RECT_H);
  for (let y = 0; y < RECT_H; y++) {
   const ny = (y + 0.5) / RECT_H;
   for (let x = 0; x < RECT_W; x++) {
    const nx = (x + 0.5) / RECT_W;
    const mapped = applyHomography(H_rectToCam, nx, ny);
    if (!mapped) {
     lut[y * RECT_W + x] = -1;
     continue;
    }
    const px = Math.min(sw - 1, Math.max(0, Math.round(mapped.x * (sw - 1))));
    const py = Math.min(sh - 1, Math.max(0, Math.round(mapped.y * (sh - 1))));
    lut[y * RECT_W + x] = (py * sw + px) * 4;
   }
  }
  rectLut = lut;
  lutWidth = sw;
  lutHeight = sh;
 }

 function syncCanvasSize(srcImage) {
  const rawW = srcImage.videoWidth || srcImage.width || 320;
  const rawH = srcImage.videoHeight || srcImage.height || 240;
  const scale = Math.min(1, 320 / Math.max(rawW, rawH));
  const targetW = Math.max(2, Math.round(rawW * scale));
  const targetH = Math.max(2, Math.round(rawH * scale));
  if (frameCanvas.width !== targetW || frameCanvas.height !== targetH) {
   frameCanvas.width = targetW;
   frameCanvas.height = targetH;
  }
  if (!panel.hidden && (preview.width !== targetW || preview.height !== targetH)) {
   preview.width = targetW;
   preview.height = targetH;
  }
  if (!rectLut || lutWidth !== targetW || lutHeight !== targetH) rebuildLut();
 }

 function sampleRectifiedFrame() {
  const srcImage = activeSource();
  if (!srcImage || !H_rectToCam) return null;
  syncCanvasSize(srcImage);
  if (!rectLut) return null;
  frameCtx.drawImage(srcImage, 0, 0, frameCanvas.width, frameCanvas.height);
  const src = frameCtx.getImageData(0, 0, frameCanvas.width, frameCanvas.height).data;
  for (let i = 0; i < RECT_W * RECT_H; i++) {
   const sIdx = rectLut[i];
   const idx = i * 3;
   if (sIdx < 0) {
    currBuffer[idx] = 0;
    currBuffer[idx + 1] = 0;
    currBuffer[idx + 2] = 0;
   } else {
    currBuffer[idx] = src[sIdx];
    currBuffer[idx + 1] = src[sIdx + 1];
    currBuffer[idx + 2] = src[sIdx + 2];
   }
  }
  return currBuffer;
 }

 function extractPrimaryBlob(curr) {
  if (!curr || !bgBuffer) return null;
  const threshold = Number(thresholdInput.value || 32) * 3;
  const showMask = !panel.hidden;
  const img = showMask ? rectImage.data : null;
  for (let i = 0; i < RECT_W * RECT_H; i++) {
   const k = i * 3;
   const diff = Math.abs(curr[k] - bgBuffer[k]) + Math.abs(curr[k + 1] - bgBuffer[k + 1]) + Math.abs(curr[k + 2] - bgBuffer[k + 2]);
   const on = diff > threshold ? 1 : 0;
   fgBuffer[i] = on;
   if (showMask) {
    const p = i * 4;
    img[p] = on ? 235 : curr[k] * 0.45;
    img[p + 1] = on ? 168 : curr[k + 1] * 0.45;
    img[p + 2] = on ? 90 : curr[k + 2] * 0.45;
    img[p + 3] = 255;
   }
  }

  // Find all 4-connected foreground clusters (excluding outer 1px border), sorted largest-first.
  visitedBuffer.fill(0);
  const clusters = [];
  for (let y = 1; y < RECT_H - 1; y++) {
   for (let x = 1; x < RECT_W - 1; x++) {
    const start = y * RECT_W + x;
    if (!fgBuffer[start] || visitedBuffer[start]) continue;
    let head = 0, tail = 0;
    queueBuffer[tail++] = start;
    visitedBuffer[start] = 1;
    let count = 0, sumX = 0, sumY = 0, sumR = 0, sumG = 0, sumB = 0;
    let minX = x, maxX = x, minY = y, maxY = y;
    while (head < tail) {
     const cur = queueBuffer[head++];
     const cx = cur % RECT_W;
     const cy = (cur - cx) / RECT_W;
     count++;
     sumX += cx;
     sumY += cy;
     sumR += curr[cur * 3];
     sumG += curr[cur * 3 + 1];
     sumB += curr[cur * 3 + 2];
     if (cx < minX) minX = cx;
     if (cx > maxX) maxX = cx;
     if (cy < minY) minY = cy;
     if (cy > maxY) maxY = cy;
     for (const next of [cur - 1, cur + 1, cur - RECT_W, cur + RECT_W]) {
      const nx = next % RECT_W;
      const ny = (next - nx) / RECT_W;
      if (nx <= 0 || nx >= RECT_W - 1 || ny <= 0 || ny >= RECT_H - 1) continue;
      if (fgBuffer[next] && !visitedBuffer[next]) {
       visitedBuffer[next] = 1;
       queueBuffer[tail++] = next;
      }
     }
    }
    if (count >= 14 && count <= RECT_W * RECT_H * 0.55) {
     clusters.push({count, sumX, sumY, minX, maxX, minY, maxY, sumR, sumG, sumB});
    }
   }
  }

  if (showMask) maskCtx.putImageData(rectImage, 0, 0);
  if (!clusters.length) return [];

  clusters.sort((a, b) => b.count - a.count);
  const usableW = Math.max(4, worldWidth - 4);
  const usableD = Math.max(4, worldDepth - 4);
  return clusters.slice(0, 8).map(cluster => {
   if (showMask) {
    maskCtx.strokeStyle = '#fff9e9';
    maskCtx.lineWidth = 2;
    maskCtx.strokeRect(cluster.minX, cluster.minY, cluster.maxX - cluster.minX + 1, cluster.maxY - cluster.minY + 1);
   }
   const nx = (cluster.sumX / cluster.count + 0.5) / RECT_W;
   const ny = (cluster.sumY / cluster.count + 0.5) / RECT_H;
   const pt = rectifiedToWorld(nx, ny, worldWidth, worldDepth, 2);
   return {
    x: pt.x,
    z: pt.z,
    width: (cluster.maxX - cluster.minX + 1) / RECT_W * usableW,
    depth: (cluster.maxY - cluster.minY + 1) / RECT_H * usableD,
    r: cluster.sumR / cluster.count / 255,
    g: cluster.sumG / cluster.count / 255,
    b: cluster.sumB / cluster.count / 255
   };
  });
 }

 function drawPreview() {
  const srcImage = activeSource();
  if (srcImage) syncCanvasSize(srcImage);
  const w = preview.width, h = preview.height;
  previewCtx.clearRect(0, 0, w, h);
  if (srcImage) {
   previewCtx.drawImage(srcImage, 0, 0, w, h);
  } else {
   previewCtx.fillStyle = '#e7ecde';
   previewCtx.fillRect(0, 0, w, h);
   previewCtx.fillStyle = '#6b766b';
   previewCtx.font = '12px sans-serif';
   previewCtx.fillText(lanActive ? '等待手机端发送画面…' : '点击上方「开启摄像头」连接手机或电脑画面', 16, h / 2);
  }
  // Draw calibration quad
  previewCtx.strokeStyle = calibratingIndex >= 0 ? '#e6a23c' : '#6b9872';
  previewCtx.lineWidth = 2;
  previewCtx.beginPath();
  quad.forEach((p, idx) => {
   const px = p.x * w, py = p.y * h;
   if (idx === 0) previewCtx.moveTo(px, py);
   else previewCtx.lineTo(px, py);
  });
  previewCtx.closePath();
  previewCtx.stroke();
  quad.forEach((p, idx) => {
   previewCtx.fillStyle = idx === calibratingIndex ? '#c95c48' : '#fff9e9';
   previewCtx.strokeStyle = '#34463a';
   previewCtx.beginPath();
   previewCtx.arc(p.x * w, p.y * h, 6, 0, Math.PI * 2);
   previewCtx.fill();
   previewCtx.stroke();
  });
 }

 function startProcessingLoop() {
  sampleTimer = setInterval(() => {
   if (!panel.hidden) drawPreview();
   if (!tracking || !bgBuffer) return;
   if (lanActive && frameSeq === lastProcessedSeq) return;
   lastProcessedSeq = frameSeq;
   const curr = sampleRectifiedFrame();
   const blob = extractPrimaryBlob(curr);
   onBlob?.(blob, 0.14);
  }, 140);
 }

 async function pollLanFrame() {
  if (!lanActive || lanFetching) return;
  lanFetching = true;
  try {
   const headers = lastEtag ? {'If-None-Match': lastEtag} : {};
   const res = await fetch('/api/frame.jpg', {cache: 'no-store', headers});
   if (res.status === 200) {
    lastEtag = res.headers.get('ETag') || '';
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    if (!lanActive) {
     bitmap.close?.();
    } else {
     const prev = remoteBitmap;
     remoteBitmap = bitmap;
     prev?.close?.();
     frameSeq++;
     bgButton.disabled = false;
    }
   }
  } catch {}
  lanFetching = false;
 }

 async function startStream() {
  if (stream || lanActive) {
   stopStream();
   drawPreview();
   setStatus('摄像头已关闭。仍可直接在世界地面拖拽放置物体。');
   return;
  }
  if (deviceSelect.value === LAN_OPTION) {
   if (location.protocol === 'file:') {
    setStatus('局域网摄像头需要通过 node prototype_c/world/serve.mjs 打开 localhost 页。');
    return;
   }
   lanActive = true;
   lastEtag = '';
   lastProcessedSeq = -1;
   startButton.textContent = '关闭摄像头';
   setStatus('正在等待手机画面… 请用手机打开 https 链接并点「开启并传输」。');
   pollLanFrame();
   lanTimer = setInterval(pollLanFrame, 140);
   startProcessingLoop();
   return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
   setStatus('当前环境不支持摄像头权限（建议使用 localhost 启动页）。');
   return;
  }
  try {
   const constraints = {
    video: deviceSelect.value ? {deviceId: {exact: deviceSelect.value}, width: {ideal: 640}, height: {ideal: 480}} : {facingMode: 'environment', width: {ideal: 640}, height: {ideal: 480}},
    audio: false
   };
   stream = await navigator.mediaDevices.getUserMedia(constraints);
   video.srcObject = stream;
   await video.play();
   await refreshDevices();
   startButton.textContent = '关闭摄像头';
   bgButton.disabled = false;
   setStatus('画面已就绪：先点「标定四角」框出白纸，再点「记下空桌面」。');
   startProcessingLoop();
  } catch (err) {
   setStatus('未能打开摄像头：' + (err?.message || '请检查权限或 USB 连接') + '。可用鼠标直接在地面拖拽。');
  }
 }

 startButton?.addEventListener('click', startStream);
 deviceSelect?.addEventListener('change', () => {
  if (stream || lanActive) {
   stopStream();
   startStream();
  }
 });
 calibrateButton?.addEventListener('click', () => {
  calibratingIndex = 0;
  setStatus('请在画面中依次点击白纸四角：1/4 左上角');
  drawPreview();
 });
 preview?.addEventListener('pointerdown', event => {
  if (calibratingIndex < 0) return;
  const rect = preview.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
  quad[calibratingIndex] = {x, y};
  calibratingIndex++;
  if (calibratingIndex >= 4) {
   calibratingIndex = -1;
   const solved = solveHomography(UNIT_QUAD, quad);
   if (solved) {
    H_rectToCam = solved;
    rebuildLut();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(quad)); } catch {}
    setStatus('四角标定完成！请清空纸面并点击「记下空桌面」。');
   } else {
    quad = DEFAULT_QUAD.map(p => ({...p}));
    H_rectToCam = solveHomography(UNIT_QUAD, quad);
    rebuildLut();
    setStatus('四个点不能共线，请重新点击「标定四角」。');
   }
  } else {
   const names = ['左上角', '右上角', '右下角', '左下角'];
   setStatus(`请点击白纸四角：${calibratingIndex + 1}/4 ${names[calibratingIndex]}`);
  }
  drawPreview();
 });

 bgButton?.addEventListener('click', () => {
  const captured = sampleRectifiedFrame();
  if (!captured) return;
  bgBuffer = new Uint8Array(captured);
  onResetMemory?.();
  trackToggle.disabled = false;
  tracking = true;
  trackToggle.checked = true;
  onToggleState?.(true);
  setStatus('已记下空桌面并开启识别！往白纸上放物品，静止 3 秒自动固化。');
 });

 trackToggle?.addEventListener('change', () => {
  tracking = trackToggle.checked && Boolean(bgBuffer);
  onToggleState?.(tracking);
  if (!tracking) onBlob?.([], 0.5);
  setStatus(tracking ? '正在实时追踪桌面物品…' : '已暂停摄像头识别。');
 });

 closeButton?.addEventListener('click', () => toggle(false));

 function toggle(force) {
  const open = typeof force === 'boolean' ? force : panel.hidden;
  panel.hidden = !open;
  panel.inert = !open;
  if (open) {
   refreshDevices();
   drawPreview();
  }
  onPanelChange?.(open);
  return open;
 }

 return {
  toggle,
  isOpen: () => !panel.hidden,
  isTracking: () => tracking
 };
}
