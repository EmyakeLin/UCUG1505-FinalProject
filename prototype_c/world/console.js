import {BODY_RADIUS, BOUNDS, CHAPTERS, KINDS, ROUND_SECONDS, SHAPES as DISCOVERY_OUTCOMES, beaconExposure, cropRegrowthFactor} from 'colony';
import {worldTime, PACE, STORY_MINUTES_PER_SECOND} from 'exhibit-clock';

// B 经营台。世界俯视图的平面坐标与放置和移动命令共用 x/z。
const FIELD = {left: BOUNDS.minX, right: BOUNDS.maxX, near: BOUNDS.minZ, far: BOUNDS.maxZ,
  step: 1, inspectionDistance: 3, start: {x: 0, z: 5}};
const LENS = {sensitivity: .004, lowest: -.48, highest: .85, initialPitch: .18};
const STOCK = {food: '食物', wood: '木料', stone: '石料', knowledge: '知识'};
const POWER_MODES = {auto: '居民自调', on: '持续供能', off: '保持关闭'};
const OUTPUTS = {built: '营造', recycled: '拆解', repairs: '翻修', harvested: '运回物资'};
const THREATS = {hunger: '饥饿', cold: '受冻', pollution: '长期落灰'};
const CARE = {hunger: '可以用世界球给它送一份食物', cold: '需要可达的暖处', pollution: '需要减轻落灰'};
const RESPONSE = {gift: '注意到新物件', pet: '回应抚摸', withdraw: '缩起身，想安静一会儿', sound: '循声转身'};
const SHAPES = {round: '圆物', long: '长条', block: '方块', monolith: '巨碑物块'};
const SECTIONS = {settle: '经营', desk: '投放', research: '科技', lives: '居民', devices: '装置'};
const MARK = {
  tree: ['#557442', 'tree'], ore: ['#7a7993', 'ore'], grazer: ['#a7583e', 'animal'],
  home: ['#81553f', 'house'], workshop: ['#8e653e', 'house'], garden: ['#557442', 'farm'],
  monolith: ['#67406f', 'monolith']
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const percent = value => Math.round(100 * (value || 0)) + '%';
const doubleDigit = n => String(n).padStart(2, '0');
function worldStamp(elapsed) {
  const {day, hour, minute} = worldTime(elapsed);
  return '第 ' + day + ' 天 ' + doubleDigit(hour) + ':' + doubleDigit(minute);
}
function healthReading(person) {
  const condition = person.health <= .30 ? '濒危' : '休养中';
  const remaining = person.health > 0 && person.health < .01 ? '不足 1%' : percent(person.health ?? 1);
  return [condition, person.recovering ? '正在好转' : THREATS[person.threat],
    '生命 ' + remaining].filter(Boolean).join(' · ');
}
function worldDuration(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds * STORY_MINUTES_PER_SECOND));
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60);
  if (days) return days + ' 天' + (hours ? ' ' + hours + ' 小时' : '');
  return hours ? hours + ' 小时' : minutes + ' 分钟';
}
function daySpeed(rate) {
  const seconds = Math.round(1440 / rate);
  if (seconds < 180) return seconds + ' 秒／天';
  const rest = seconds % 60;
  return Math.floor(seconds / 60) + ' 分' + (rest ? rest + ' 秒' : '钟') + '／天';
}
function setText(node, value) {
  const text = String(value);
  if (node.textContent !== text) node.textContent = text;
}
function siteAt(entities, position) {
  let selected = null, best = FIELD.inspectionDistance;
  for (const site of entities) {
    const kind = KINDS[site.kind];
    const dx = Math.abs(site.x - position.x), dz = Math.abs(site.z - position.z);
    const distance = kind.width && kind.depth
      ? Math.hypot(Math.max(0, dx - kind.width / 2), Math.max(0, dz - kind.depth / 2))
      : Math.max(0, Math.hypot(dx, dz) - site.radius);
    if (distance < best) { selected = site; best = distance; }
  }
  return selected;
}
function siteReading(site, state) {
  if (!site) return '附近空地';
  const parts = [KINDS[site.kind].name];
  if (site.life > 0) parts.push(site.age >= site.life ? '寿命已尽，等待居民拆解' : '剩余寿命约 ' + worldDuration(site.life - site.age));
  if (site.capacity > 0) parts.push('可采 ' + site.stock + ' / ' + site.capacity);
  if (site.kind === 'tree' || site.kind === 'garden') parts.push('此处环境下的再生速度 ' + percent(cropRegrowthFactor(state, site)));
  if (site.kind === 'monolith') parts.push(state.energy.running ? '正在供能' : '已停供',
    '碑旁余温 ' + percent(state.energy.warmth), '本碑滤料余量 ' + percent(site.filter));
  return parts.join(' · ');
}
function ballBearing(ball, person, closeDistance = 1) {
  const x = person.x - ball.x, z = person.z - ball.z;
  const distance = Math.hypot(x, z);
  if (distance < closeDistance) return '就在世界球身边';
  if (!ball.possessed) return '距世界球 ' + distance.toFixed(1);
  const right = -Math.cos(ball.heading) * x + Math.sin(ball.heading) * z;
  const forward = Math.sin(ball.heading) * x + Math.cos(ball.heading) * z;
  const bearing = ['前方', '右前', '右侧', '右后', '后方', '左后', '左侧', '左前'];
  const index = (Math.round(Math.atan2(right, forward) / (Math.PI / 4)) + bearing.length) % bearing.length;
  return '世界球' + bearing[index] + ' ' + distance.toFixed(1);
}
function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function action(text, run) {
  const button = element('button', 'c-button', text);
  button.type = 'button';
  button.addEventListener('click', run);
  return button;
}

function fieldNotebook(holder, count, notify) {
  const rows = new Map();
  let known = null, previous = null;
  for (const [shape, label] of Object.entries(SHAPES)) {
    const row = element('div', 'c-specimen-row'), results = element('dd');
    row.append(element('dt', '', label), results); holder.append(row);
    rows.set(shape, results);
  }
  const total = Object.values(DISCOVERY_OUTCOMES).reduce((sum, outcomes) => sum + outcomes.length, 0);
  return entries => {
    const signature = entries.join('|');
    if (signature === previous) return;
    const found = new Set(entries), additions = [];
    let completed = 0;
    for (const [shape, row] of rows) {
      const outcomes = DISCOVERY_OUTCOMES[shape];
      const names = [];
      for (const kind of outcomes) {
        const code = shape + '/' + kind;
        if (!found.has(code)) continue;
        const name = KINDS[kind].name;
        names.push(name);
        if (known && !known.has(code)) additions.push(SHAPES[shape] + ' → ' + name);
      }
      completed += names.length;
      const missing = outcomes.length - names.length;
      if (shape === 'monolith' && missing) names.push('供能巨碑 · 尚未投放');
      else if (missing) names.push(missing + ' 种待发现');
      setText(row, names.join('、'));
    }
    setText(count, completed + ' / ' + total);
    if (additions.length) notify('图鉴新发现 · ' + additions.join('，') + '。');
    known = found; previous = signature;
  };
}

function fieldMap(canvas, selected, read, pendingDrop, change, place) {
  const ctx = canvas.getContext('2d');
  const width = FIELD.right - FIELD.left, depth = FIELD.far - FIELD.near;
  canvas.style.setProperty('--field-aspect', width / depth);
  // A single pixels-per-unit scale drives the visible field, footprints and inverse pointer map.
  const project = (w, h) => {
    const scale = Math.min(w / width, h / depth);
    return {scale, left: (w - width * scale) / 2, top: (h - depth * scale) / 2};
  };
  const stamp = (x, z) => {
    selected.x = clamp(Math.round(x), FIELD.left + 1, FIELD.right - 1);
    selected.z = clamp(Math.round(z), FIELD.near + 1, FIELD.far - 1);
    change();
    paint();
  };
  const pointAt = event => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const {scale, left, top} = project(rect.width, rect.height);
    stamp(FIELD.left + (event.clientX - rect.left - left) / scale,
      FIELD.near + (event.clientY - rect.top - top) / scale);
  };
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    canvas.focus();
    canvas.setPointerCapture(event.pointerId);
    pointAt(event);
  });
  canvas.addEventListener('pointermove', event => {
    if (canvas.hasPointerCapture(event.pointerId)) pointAt(event);
  });
  canvas.addEventListener('dblclick', event => { pointAt(event); place(); });
  canvas.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); if (!event.repeat) place(); return; }
    const directions = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
    const d = directions[event.key];
    if (d) {
      event.preventDefault();
      stamp(selected.x + d[0] * FIELD.step, selected.z + d[1] * FIELD.step);
    }
  });
  function paint() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const {scale, left, top} = project(w, h);
    const px = x => left + (x - FIELD.left) * scale;
    const pz = z => top + (z - FIELD.near) * scale;
    const snapshot = read();
    ctx.strokeStyle = '#afbd9e';
    ctx.lineWidth = .7;
    ctx.beginPath();
    for (let i = FIELD.left + 4; i < FIELD.right; i += 4) { ctx.moveTo(px(i), 0); ctx.lineTo(px(i), h); }
    for (let i = FIELD.near + 4; i < FIELD.far; i += 4) { ctx.moveTo(0, pz(i)); ctx.lineTo(w, pz(i)); }
    ctx.stroke();
    ctx.strokeStyle = '#81745d';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(left + .75, top + .75, width * scale - 1.5, depth * scale - 1.5);
    for (const item of snapshot.entities) {
      const x = px(item.x), y = pz(item.z);
      const [color, glyph] = MARK[item.kind] || MARK.ore;
      const kind = KINDS[item.kind], radius = item.radius * scale;
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = color; ctx.globalAlpha = .26;
      ctx.beginPath();
      if (kind.width && kind.depth) {
        ctx.rect(-kind.width * scale / 2, -kind.depth * scale / 2, kind.width * scale, kind.depth * scale);
      } else ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = .76; ctx.strokeStyle = color;
      ctx.lineWidth = .65; ctx.stroke(); ctx.globalAlpha = 1;
      ctx.scale(radius * .13, radius * .13);
      ctx.fillStyle = color;
      ctx.beginPath();
      if (glyph === 'house') { ctx.moveTo(-5, 0); ctx.lineTo(0, -5); ctx.lineTo(5, 0); ctx.lineTo(4, 4); ctx.lineTo(-4, 4); }
      if (glyph === 'ore') { ctx.moveTo(0, -4); ctx.lineTo(4, 0); ctx.lineTo(0, 4); ctx.lineTo(-4, 0); }
      if (glyph === 'animal') ctx.ellipse(0, 0, 4, 2.5, -.45, 0, Math.PI * 2);
      if (glyph === 'tree') { ctx.moveTo(0, -5); ctx.lineTo(4, 3); ctx.lineTo(-4, 3); }
      if (glyph === 'farm') ctx.rect(-4, -3, 8, 6);
      if (glyph === 'monolith') { ctx.moveTo(0, -6); ctx.lineTo(3, -2); ctx.lineTo(2, 5); ctx.lineTo(-2, 5); ctx.lineTo(-3, -2); }
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
    ctx.fillStyle = '#293d38';
    for (const resident of snapshot.residents) {
      ctx.beginPath(); ctx.arc(px(resident.x), pz(resident.z), BODY_RADIUS.resident * scale, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = '#00777a';
    const ballRadius = BODY_RADIUS.ball * scale;
    ctx.lineWidth = Math.min(2, ballRadius * .65);
    ctx.beginPath(); ctx.arc(px(snapshot.ball.x), pz(snapshot.ball.z), ballRadius - ctx.lineWidth / 2, 0, Math.PI * 2); ctx.stroke();
    const pending = pendingDrop();
    if (pending) {
      ctx.fillStyle = '#8f542e7f';
      ctx.fillRect(px(pending.x - pending.width / 2), pz(pending.z - pending.depth / 2), pending.width * scale, pending.depth * scale);
    }
    const x = px(selected.x), y = pz(selected.z);
    ctx.strokeStyle = '#b4472b';
    ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.moveTo(x - 12, y); ctx.lineTo(x - 5, y);
    ctx.moveTo(x + 5, y); ctx.lineTo(x + 12, y); ctx.moveTo(x, y - 12); ctx.lineTo(x, y - 5);
    ctx.moveTo(x, y + 5); ctx.lineTo(x, y + 12); ctx.stroke();
  }
  return paint;
}

function explorerInput({view, owner, read, command, setView, notify, toggle, interact, cycle, refresh}) {
  let driving = false, mouseWalk = false, hadLock = false, firstPerson = false;
  let yaw = 0, pitch = LENS.initialPitch;
  let press = null, holdTimer, lastWheel = -Infinity;
  const keys = new Set();
  const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']);
  const camera = () => setView({firstPerson, yaw, pitch});
  const flip = () => {
    firstPerson = !firstPerson;
    toggle.setAttribute('aria-pressed', String(firstPerson));
    setText(toggle, firstPerson ? '切换到第三视角' : '切换到第一视角');
    camera();
  };
  const move = () => {
    if (!driving) return;
    const pressed = (...codes) => codes.some(k => keys.has(k)) ? 1 : 0;
    const forward = Math.max(Number(mouseWalk), pressed('KeyW', 'ArrowUp')) - pressed('KeyS', 'ArrowDown');
    const right = pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft');
    const dx = Math.sin(yaw) * forward - Math.cos(yaw) * right;
    const dz = Math.cos(yaw) * forward + Math.sin(yaw) * right;
    const length = Math.max(1, Math.hypot(dx, dz));
    command({type: 'move', dx: dx / length, dz: dz / length, heading: yaw});
  };
  function release() {
    if (!driving) return;
    driving = false;
    clearTimeout(holdTimer); press = null;
    mouseWalk = false; keys.clear();
    command({type: 'release'});
    if (document.pointerLockElement === view) document.exitPointerLock();
    owner.classList.remove('c-driving');
  }
  function enter(lockPointer = true) {
    if (driving) return true;
    const response = command({type: 'possess'});
    if (response?.ok === false) { notify(response.message); return false; }
    driving = true;
    yaw = read().ball.heading || 0;
    camera();
    owner.classList.add('c-driving');
    view.focus({preventScroll: true});
    if (lockPointer && view.requestPointerLock) {
      try { view.requestPointerLock()?.catch(() => {}); } catch {}
    }
    refresh();
    return true;
  }
  view.addEventListener('pointerdown', event => {
    if (event.target.closest?.('button')) return;
    if (event.button === 2 && driving) {
      event.preventDefault(); notify(command({type: 'pet'}).message); return;
    }
    if (event.button !== 0 || press || !event.isPrimary) return;
    event.preventDefault();
    const canAct = driving;
    if (!enter(event.pointerType === 'mouse')) return;
    press = {id: event.pointerId, x: event.clientX, y: event.clientY, drift: 0, canAct};
    if (event.pointerType !== 'mouse') view.setPointerCapture(event.pointerId);
    holdTimer = setTimeout(() => { if (press && driving) { mouseWalk = true; move(); } }, 180);
  });
  view.addEventListener('contextmenu', event => { if (driving) event.preventDefault(); });
  const stopMouse = event => {
    if (!press || press.id !== event.pointerId || (event.type === 'pointerup' && event.button !== 0)) return;
    clearTimeout(holdTimer);
    const tap = press.canAct && !mouseWalk && event.type === 'pointerup';
    press = null;
    if (mouseWalk) { mouseWalk = false; move(); }
    if (tap && driving) interact();
  };
  const turn = event => {
    if (!driving || (!document.pointerLockElement && (!press || !view.contains(event.target)))) return;
    if (event.target.closest?.('button')) return;
    let dx = event.movementX, dy = event.movementY;
    if (event.pointerType !== 'mouse') {
      if (!press || press.id !== event.pointerId) return;
      dx = event.clientX - press.x; dy = event.clientY - press.y;
      press.x = event.clientX; press.y = event.clientY;
    }
    if (press) {
      press.drift += Math.hypot(dx, dy);
      if (press.drift > 6) press.canAct = false;
    }
    yaw -= dx * LENS.sensitivity;
    pitch = clamp(pitch - dy * LENS.sensitivity, LENS.lowest, LENS.highest);
    camera(); move();
  };
  view.addEventListener('wheel', event => {
    if (!driving || !event.deltaY) return;
    event.preventDefault();
    if (event.timeStamp - lastWheel > 160) { cycle(Math.sign(event.deltaY)); lastWheel = event.timeStamp; }
  }, {passive: false});
  const keyDown = event => {
    if (event.code === 'Escape') { release(); return; }
    if (event.target.closest('button') && ['Enter', 'Space'].includes(event.code)) return;
    if (event.code === 'Enter' && !driving && !event.repeat) { event.preventDefault(); enter(); return; }
    if (event.code === 'KeyF' && !event.repeat) { event.preventDefault(); flip(); return; }
    if (driving && ['KeyE', 'KeyQ'].includes(event.code)) {
      event.preventDefault();
      if (!event.repeat) { if (event.code === 'KeyE') interact(); else cycle(1); }
      return;
    }
    if (event.code === 'Space' && driving) {
      event.preventDefault(); if (!event.repeat) notify(command({type: 'pet'}).message); return;
    }
    if (!driving || !movementKeys.has(event.code)) return;
    event.preventDefault();
    if (!keys.has(event.code)) { keys.add(event.code); move(); }
  };
  const keyUp = event => { if (keys.delete(event.code)) move(); };
  const lockChange = () => {
    const locked = document.pointerLockElement === view;
    if (locked && !driving) { document.exitPointerLock(); return; }
    if (!locked && hadLock) release();
    hadLock = locked;
  };
  const onVisibility = () => { if (document.hidden) release(); };
  view.addEventListener('keydown', keyDown);
  view.addEventListener('focusout', event => { if (!view.contains(event.relatedTarget)) release(); });
  toggle.addEventListener('click', flip);
  document.addEventListener('pointerlockchange', lockChange);
  document.addEventListener('pointermove', turn);
  document.addEventListener('pointerup', stopMouse);
  document.addEventListener('pointercancel', stopMouse);
  document.addEventListener('keyup', keyUp);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('blur', release);
  return {
    enter,
    update: () => { if (driving && (read().ball.possessed <= 0 || read().ended)) release(); },
    dispose: () => {
      release();
      document.removeEventListener('pointerlockchange', lockChange);
      document.removeEventListener('pointermove', turn);
      document.removeEventListener('pointerup', stopMouse);
      document.removeEventListener('pointercancel', stopMouse);
      document.removeEventListener('keyup', keyUp);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', release);
    }
  };
}

export function createConsole({root, state, tech, command, openDisplay, setView,
  onMicrophone, onCamera, onCalibrate, onBackground, onRegisterMonolith, onClearMonolith, readMonolithStatus,
  isSoundOn, onSoundToggle, resetWorld,
  pendingDrop = () => null, readBallInteractions, readExhibit, onExhibit, inspectDrop}) {
  const read = typeof state === 'function' ? state : () => state;
  const frame = element('main', 'colony-console');
  frame.innerHTML = `
  <aside class="c-rail" aria-label="经营面板">
    <header class="c-mast"><div><h1>聚落经营台</h1><p data-id="season"></p></div><button type="button" data-id="open-a" class="c-display">打开展示屏 ↗</button></header>
    <div class="c-roundline"><span><span data-id="round"></span> <strong data-id="clock"></strong></span><span data-id="speed-readout"></span></div>
    <div class="c-actions"><button type="button" data-id="pause">暂停</button><button type="button" data-id="restart-now">重新开局</button></div>
    <progress data-id="round-progress" class="c-round-progress" aria-label="十个游戏日的进度"></progress>
    <nav data-id="tabs" class="c-tabs" aria-label="面板栏目"></nav>
    <div class="c-page-scroll">
      <section data-page="settle">
        <div class="c-block c-winter-life">
          <div class="c-heading"><h2 data-id="phase-title"></h2><span data-id="phase-time"></span></div>
          <p data-id="phase-description" class="c-help"></p>
          <p data-id="life-now" class="c-life-now"></p>
        </div>
        <div class="c-block">
          <div class="c-heading"><h2>巨碑供能</h2><strong data-id="power-state"></strong></div>
          <dl class="c-conditions">
            <div><dt>寒冷程度</dt><dd data-id="demand"></dd></div><div><dt>碑旁余温</dt><dd data-id="warmth"></dd></div>
            <div><dt>污染累积</dt><dd data-id="pollution"></dd></div>
          </dl>
          <div data-id="power" class="c-choice" role="group" aria-label="巨碑供能方式"></div>
          <p data-id="power-effect" class="c-help"></p>
          <button type="button" class="c-site-link" data-id="inspect-crop"></button>
        </div>
        <div class="c-block"><h2>仓储</h2><dl data-id="stock" class="c-stock"></dl></div>
        <div class="c-block"><h2>采集优先项</h2>
          <div data-id="priority" class="c-choice c-priority" role="group" aria-label="采集优先项"></div>
          <p class="c-help">居民挑选下一份工作时会考虑这个偏好，也会顾及自己的体力和手里的物资。</p>
        </div>
        <button type="button" data-id="desk-shortcut" class="c-desk-shortcut">去地图投放物件</button>
      </section>
      <section data-page="desk" hidden>
        <div class="c-block"><div class="c-heading"><h2>桌面投放</h2><output data-id="coordinates"></output></div>
          <p class="c-help">选好物件，在石界以内双击空地投放。也可用方向键选点、回车放下。巨碑物块固定生成供能巨碑。</p>
          <div data-id="shapes" class="c-choice" role="group" aria-label="投放物件"></div>
          <canvas data-id="map" class="c-map" tabindex="0" aria-label="点选位置，双击放下；方向键选点，回车放下"></canvas>
          <p class="c-map-key"><span>十字为落点</span><span>紫色为巨碑</span><span>青环为世界球</span></p>
          <p data-id="site" class="c-site"></p>
          <button data-id="drop" class="c-button c-primary" type="button">在落点放下物品</button>
          <details class="c-notebook"><summary>物种与物件图鉴 <output data-id="discover-count"></output></summary>
            <p class="c-help">普通物件随摆放地点和颜色生成不同东西。首次发现一种组合会获得 1 知识。</p>
            <dl data-id="discoveries"></dl>
          </details>
        </div>
      </section>
      <section data-page="research" hidden><div class="c-block"><div class="c-heading"><h2>科技树</h2><strong data-id="knowledge"></strong></div>
        <div data-id="tech"></div></div></section>
      <section data-page="lives" hidden><div class="c-block"><h2>本局生产</h2><dl data-id="output" class="c-stock"></dl></div>
        <div class="c-block"><div class="c-heading"><h2>居民观察</h2><span data-id="population"></span></div>
        <div class="c-resident c-column-head"><span>居民及行动</span><span>心情</span><span>精力</span></div>
        <div data-id="residents"></div></div>
        <details data-id="deceased" class="c-block" hidden><summary data-id="deceased-label"></summary>
          <ul data-id="deceased-list"></ul></details></section>
      <section data-page="devices" hidden>
        <div class="c-block c-exhibit"><div class="c-heading"><h2>展场时钟</h2><output data-id="exhibit-state"></output></div>
          <div data-id="exhibit-modes" class="c-choice c-input-modes" role="group" aria-label="展场模拟输入"></div>
          <div data-id="presence-buttons" class="c-choice" role="group" aria-label="观众状态">
            <button type="button" data-id="approach">有人靠近</button><button type="button" data-id="depart">观众离开</button>
          </div>
          <div data-id="proximity-input" class="c-range" hidden>
            <label>接近程度 <input data-id="proximity" type="range" min="0" max="100" step="1"></label>
            <div class="c-range-scale"><span>远离桌面</span><output data-id="proximity-value"></output><span>靠近桌面</span></div>
          </div>
          <div data-id="speed-input" class="c-range" hidden>
            <label>每现实秒经过的世界分钟 <input data-id="set-speed" type="range" min="1" max="30" step=".1"></label>
            <div class="c-range-scale"><span>1 分钟</span><output data-id="manual-value"></output><span>30 分钟</span></div>
          </div>
          <p data-id="pace-detail" class="c-help"></p>
          <button type="button" data-id="exhibit-drop" class="c-exhibit-drop">模拟放下一件实物</button>
        </div>
        <div class="c-block"><h2>桌面摄像头</h2>
        <div class="c-actions"><button type="button" data-id="cam-local">本机摄像头</button><button type="button" data-id="cam-phone">手机画面</button><button type="button" data-id="cam-off">关闭摄像头</button></div>
        <div id="sensor-preview"></div><div class="c-actions"><button type="button" data-id="calibrate">标定桌面四角</button><button type="button" data-id="background">记下空桌面</button></div>
        <p class="c-help">沿桌面左上、右上、右下、左下点选四角，再清空桌面记录背景。</p>
      </div><div class="c-block"><div class="c-heading"><h2>巨碑物块</h2><output data-id="monolith-state"></output></div>
        <p class="c-help">记好空桌面后，点登记，只放入代表巨碑的样块。录取后拿走它。此后再把它放到空地上，静置三秒就会生成巨碑。</p>
        <div class="c-actions"><button type="button" data-id="register-monolith">登记物块</button><button type="button" data-id="clear-monolith">清除登记</button></div>
      </div><div class="c-block"><h2>环境声音</h2><button type="button" data-id="mic">开启／关闭麦克风</button>
        <button type="button" data-id="sound" aria-pressed="true">游戏音效</button>
      </div><div class="c-block"><h2>展示窗口</h2><button type="button" data-id="full">经营台全屏</button></div></section>
    </div>
    <p id="sensor-status" role="status" hidden></p>
    <p data-id="status" class="c-status" role="status" hidden></p>
    <section data-id="summary" class="c-summary" hidden><small>本局结局</small><h2 data-id="ending"></h2><p data-id="ending-desc"></p><p data-id="summary-text"></p>
      <details data-id="records"><summary>各时节的生活记录</summary><ol data-id="chapter-log"></ol></details>
      <button type="button" data-id="reset" class="c-primary">重新开局</button></section>
  </aside>
  <div id="explore" tabindex="0" role="region" aria-label="世界球探索镜头，点击或按回车操控世界球">
    <div data-id="orb-controls" class="c-orb-controls" hidden>
      <p data-id="orb-reply" class="c-orb-reply" role="status" hidden></p>
      <div class="c-orb-tools"><span data-id="orb-guide"></span>
        <button type="button" data-id="interact" class="c-primary"></button>
        <button type="button" data-id="cycle" aria-label="切换附近的互动" hidden></button>
      </div>
    </div>
  </div>
  <section class="c-log" aria-label="世界日志与镜头操作"><div class="c-lensbar"><div><strong>世界球</strong><span data-id="ball-status"></span></div>
    <button type="button" data-id="lens" aria-pressed="false">切换到第一视角</button><button type="button" data-id="pet">抚摸</button></div>
    <div class="c-journal"><div class="c-journal-header"><h2>世界日志</h2><p data-id="view-help"></p></div><ol data-id="events"></ol></div>
  </section>`;
  root.append(frame);
  const refs = Object.fromEntries(Array.from(frame.querySelectorAll('[data-id]'), n => [n.dataset.id, n]));
  const sel = {...FIELD.start};
  let shape = 'block', selectedPage = 'settle', feedbackTimer, orbReplyTimer;
  const showStatus = message => {
    if (!message) return;
    setText(refs.status, message); refs.status.hidden = false;
    clearTimeout(feedbackTimer); feedbackTimer = setTimeout(() => { refs.status.hidden = true; }, 6000);
  };
  const updateNotebook = fieldNotebook(refs.discoveries, refs['discover-count'], showStatus);
  const send = action => {
    if (read().ended && action.type !== 'drop') return;
    const response = command(action);
    showStatus(response?.message);
    update();
    return response;
  };
  const tabs = {}, pageScroll = frame.querySelector('.c-page-scroll');
  const select = name => {
    selectedPage = name;
    for (const part of frame.querySelectorAll('[data-page]')) part.hidden = part.dataset.page !== name;
    frame.querySelector('#sensor-status').hidden = name !== 'devices';
    for (const [key, tab] of Object.entries(tabs)) tab.setAttribute('aria-pressed', String(key === name));
    pageScroll.scrollTop = 0;
    update();
  };
  for (const [id, label] of Object.entries(SECTIONS)) {
    tabs[id] = action(label, () => select(id));
    tabs[id].setAttribute('aria-pressed', String(id === selectedPage));
    refs.tabs.append(tabs[id]);
  }
  refs['desk-shortcut'].addEventListener('click', () => select('desk'));
  const exhibitModes = {buttons: '按钮模拟', proximity: '接近滑块', speed: '速度滑块'};
  function signalExhibit(signal) {
    onExhibit(signal);
    update();
  }
  const modeButtons = Object.entries(exhibitModes).map(([mode, label]) => {
    const btn = action(label, () => signalExhibit({type: 'inputMode', mode}));
    refs['exhibit-modes'].append(btn);
    return {mode, btn};
  });
  refs.approach.addEventListener('click', () => signalExhibit({type: 'presence', present: true}));
  refs.depart.addEventListener('click', () => signalExhibit({type: 'presence', present: false}));
  refs.proximity.addEventListener('input', e => signalExhibit({type: 'proximity', value: e.target.valueAsNumber / 100}));
  refs['set-speed'].addEventListener('input', e => signalExhibit({type: 'speed', rate: e.target.valueAsNumber}));
  function updateExhibit(exhibit, state) {
    const {inputMode, rate, target, manualRate, present, proximity} = exhibit;
    for (const {mode, btn} of modeButtons) btn.setAttribute('aria-pressed', String(mode === inputMode));
    refs['presence-buttons'].hidden = inputMode !== 'buttons';
    refs['proximity-input'].hidden = inputMode !== 'proximity';
    refs['speed-input'].hidden = inputMode !== 'speed';
    refs.approach.setAttribute('aria-pressed', String(present));
    refs.depart.setAttribute('aria-pressed', String(!present));
    refs.proximity.value = Math.round(proximity * 100);
    refs['set-speed'].value = manualRate;
    setText(refs['proximity-value'], refs.proximity.value + '%');
    setText(refs['manual-value'], daySpeed(manualRate));
    const stateLabel = inputMode === 'speed' ? '手动调速' : present ? '有人在场' : '无人';
    setText(refs['exhibit-state'], stateLabel);
    let detail;
    if (state.ended) detail = worldStamp(state.elapsed) + ' 封卷。下一件实物将开始新一轮。';
    else if (Math.abs(rate - target) > .005)
      detail = (target < rate ? '正在减速至 ' : '正在加速至 ') + daySpeed(target) + '。';
    else if (inputMode === 'speed') detail = '摄像头画面明显变化或你操控世界球时，世界会退出手动调速，在 1 秒内放慢。';
    else if (rate === PACE.slow)
      detail = '可以看清小球。再过 ' + Math.max(0, Math.ceil(20 - exhibit.idleSeconds)) + ' 秒无操作，世界将开始加速。';
    else if (present) detail = '观众仍在场。摄像头画面明显变化或你操控世界球时，世界会迅速放慢。';
    else detail = '有人靠近会在 10 秒内放慢。摄像头画面明显变化时立即减速，1 秒内到最慢。';
    setText(refs['pace-detail'], detail);
  }
  const powerButtons = Object.entries(POWER_MODES).map(([mode, label]) => {
    const btn = action(label, () => send({type: 'power', mode}));
    refs.power.append(btn); return {mode, btn};
  });
  const priorityButtons = [null, 'wood', 'food', 'stone'].map(resource => {
    const btn = action(resource ? STOCK[resource] : '自主', () => send({type: 'priority', resource}));
    refs.priority.append(btn); return {resource, btn};
  });
  function metricCells(holder, labels) {
    const values = {};
    for (const [key, label] of Object.entries(labels)) {
      const entry = element('div', 'c-stock-entry');
      values[key] = element('dd');
      entry.append(element('dt', '', label), values[key]); holder.append(entry);
    }

    return values;
  }
  const amount = metricCells(refs.stock, STOCK), outputs = metricCells(refs.output, OUTPUTS);
  const techCards = tech.map(item => {
    const line = element('article', 'c-tech');
    const heading = element('div', 'c-heading');
    const cost = element('span', '', item.cost + ' 知识');
    heading.append(element('h3', '', item.name), cost);
    const need = element('p', 'c-help');
    const btn = action('研究', () => send({type: 'research', id: item.id}));
    line.append(heading, element('p', '', item.description), need, btn); refs.tech.append(line);
    return {item, need, btn};
  });
  const shapeButtons = Object.entries(SHAPES).map(([id, label]) => {
    const btn = action(label, () => {
      shape = id;
      for (const option of shapeButtons) option.btn.setAttribute('aria-pressed', String(option.id === id));
    });
    btn.setAttribute('aria-pressed', String(shape === id)); refs.shapes.append(btn); return {id, btn};
  });
  const coords = () => {
    setText(refs.coordinates, 'X ' + Number(sel.x.toFixed(1)) + '　Z ' + Number(sel.z.toFixed(1)));
    const state = read();
    setText(refs.site, siteReading(siteAt(state.entities, sel), state));
  };
  const place = () => { if (!refs.drop.disabled) send({type: 'drop', x: sel.x, z: sel.z, shape}); };
  const paint = fieldMap(refs.map, sel, read, pendingDrop, coords, place); coords();
  let observedCrop;
  refs['inspect-crop'].addEventListener('click', () => {
    if (!observedCrop) return;
    sel.x = observedCrop.x; sel.z = observedCrop.z;
    select('desk'); refs.map.focus({preventScroll: true});
  });
  refs.drop.addEventListener('click', place);
  refs['exhibit-drop'].addEventListener('click', () => {
    // An operator can test a real placement before a camera is connected.
    // Prefer the point already selected on the map, then the nearest free plot.
    let spot = {type: 'drop', shape, x: sel.x, z: sel.z};
    if (!inspectDrop(spot).ok) {
      let nearest = Infinity;
      for (let z = FIELD.near + 2; z <= FIELD.far - 2; z += 3) {
        for (let x = FIELD.left + 2; x <= FIELD.right - 2; x += 3) {
          const distance = Math.hypot(x - sel.x, z - sel.z);
          if (distance >= nearest) continue;
          const candidate = {type: 'drop', shape, x, z};
          if (inspectDrop(candidate).ok) { spot = candidate; nearest = distance; }
        }
      }
    }
    if (send(spot)?.ok) { sel.x = spot.x; sel.z = spot.z; coords(); }
  });
  refs.pet.addEventListener('click', () => send({type: 'pet'}));
  refs.pause.addEventListener('click',()=>{onExhibit({type:'pause',value:!readExhibit().paused});update();});
  refs['restart-now'].addEventListener('click',()=>refs.reset.click());
  refs.reset.addEventListener('click', () => {
    if (!confirm('重新开局会替换这次存档。继续吗？')) return;
    refs.records.open = false; refs.status.hidden = true;
    resetWorld(); select('settle'); tabs.settle.focus({preventScroll: true});
  });
  refs['open-a'].addEventListener('click', () => {
    try {
      if (!openDisplay()) showStatus('浏览器没有打开世界展示屏，请允许此页面打开弹窗。');
    } catch (error) {
      showStatus('展示屏启动失败。' + error.message);
    }
  });
  const deviceAction = (id, run) => refs[id].addEventListener('click', async () => {
    try { await run(); } catch (error) { showStatus(error?.message || '设备操作失败'); }
  });
  deviceAction('full', async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  });
  const onFull = () => setText(refs.full, document.fullscreenElement ? '退出经营台全屏' : '经营台全屏');
  document.addEventListener('fullscreenchange', onFull);
  deviceAction('mic', onMicrophone);
  refs.sound.addEventListener('click', () => { onSoundToggle(); update(); });
  deviceAction('cam-local', () => onCamera('device')); deviceAction('cam-phone', () => onCamera('phone')); deviceAction('cam-off', () => onCamera('off'));
  deviceAction('calibrate', onCalibrate); deviceAction('background', onBackground);
  deviceAction('register-monolith', () => { onRegisterMonolith(); update(); });
  deviceAction('clear-monolith', () => { onClearMonolith(); update(); });
  const view = frame.querySelector('#explore');
  let options = [], chosen = null, pinned = null;
  const optionKey = option => option.kind + '/' + option.targetId;
  function showOrbReply(message) {
    if (!message) return;
    if (!read().ball.possessed) { showStatus(message); return; }
    setText(refs['orb-reply'], message); refs['orb-reply'].hidden = false;
    clearTimeout(orbReplyTimer);
    orbReplyTimer = setTimeout(() => { refs['orb-reply'].hidden = true; }, 4200);
  }
  function updateOrb(s) {
    const active = !s.ended;
    refs['orb-controls'].hidden = !active;
    if (!active) { chosen = pinned = null; options = []; refs['orb-reply'].hidden = true; return; }
    const cargo = s.ball.cargo;
    const holding = cargo ? '携带 ' + cargo.amount + ' 份' + STOCK[cargo.kind] : '空手';
    if (!s.ball.possessed) {
      chosen = pinned = null; options = []; refs['orb-reply'].hidden = refs.cycle.hidden = true;
      refs.interact.hidden = false; setText(refs.interact, '操控世界球');
      setText(refs['orb-guide'], cargo ? holding + ' · 正尝试送回公仓，可接手' : '走近果树采集，或帮帮身边的居民');
      return;
    }
    options = readBallInteractions();
    chosen = options.find(option => optionKey(option) === pinned) || options[0] || null;
    if (!chosen || optionKey(chosen) !== pinned) pinned = null;
    if ((!chosen && document.activeElement === refs.interact) ||
        (options.length < 2 && document.activeElement === refs.cycle)) view.focus({preventScroll: true});
    refs.interact.hidden = !chosen;
    if (chosen) setText(refs.interact, 'E · ' + chosen.label);
    refs.cycle.hidden = options.length < 2;
    if (!refs.cycle.hidden) setText(refs.cycle, '切换 ' + (options.indexOf(chosen) + 1) + '/' + options.length);
    let guide = chosen ? holding + ' · ' + ballBearing(s.ball, chosen, .18) : holding;
    if (cargo && !['unload', 'craft', 'serviceFilter', 'feedResident'].includes(chosen?.kind)) {
      guide += ' · 公仓' + ballBearing(s.ball, {x: 0, z: 0}).replace(/^世界球/, '在');
      if (cargo.kind === 'stone') guide += ' · 也可带去巨碑换滤料';
      else if (cargo.kind === 'wood') guide += ' · 工坊可制样';
      else if (cargo.kind === 'food') {
        const patient = s.residents.find(p => p.ailing && p.threat === 'hunger');
        if (patient) guide += ' · ' + patient.name + '需要食物，' + ballBearing(s.ball, patient);
      }
    } else if (!chosen) {
      let nearest = null, distance = Infinity;
      for (const site of s.entities) {
        if (site.stock <= 0 || !['tree', 'garden', 'ore'].includes(site.kind) || (site.life > 0 && site.age >= site.life)) continue;
        const d = Math.hypot(site.x - s.ball.x, site.z - s.ball.z);
        if (d < distance) { distance = d; nearest = site; }
      }
      guide += nearest ? ' · ' + KINDS[nearest.kind].name + ballBearing(s.ball, nearest).replace(/^世界球/, '在')
        : ' · 走近居民可以帮忙';
    }
    setText(refs['orb-guide'], guide);
  }
  function interact() {
    if (!chosen) { showOrbReply('靠近想帮助的居民或要采集的物件。'); return; }
    const result = command({type: 'interact', kind: chosen.kind, targetId: chosen.targetId});
    showOrbReply(result.message);
    pinned = null; update();
  }
  function cycle(direction) {
    if (options.length < 2) return;
    pinned = optionKey(options[(options.indexOf(chosen) + direction + options.length) % options.length]);
    updateOrb(read());
  }
  refs.cycle.addEventListener('click', () => { view.focus({preventScroll: true}); cycle(1); });
  refs.interact.addEventListener('click', () => {
    if (read().ball.possessed) { view.focus({preventScroll: true}); interact(); } else input.enter(false);
  });
  const input = explorerInput({view, owner: frame, read, command,
    setView, notify: showOrbReply, toggle: refs.lens, interact, cycle, refresh: update});
  const residentRows = new Map(), journalRows = new Map();
  let recordedDeaths = -1;
  function updateResidents(s) {
    for (const resident of s.residents) {
      let parts = residentRows.get(resident.id);
      if (!parts) {
        const row = element('div', 'c-resident'), details = element('div');
        const name = element('strong'), job = element('small'), mood = element('span'), energy = element('span');
        details.append(name, job); row.append(details, mood, energy); refs.residents.append(row);
        parts = {row, name, job, mood, energy}; residentRows.set(resident.id, parts);
      }
      const cargo = resident.cargo ? ' · 携带 ' + resident.cargo.amount + ' ' + STOCK[resident.cargo.kind] : '';
      const reaction = resident.reaction?.until > s.actionElapsed ? RESPONSE[resident.reaction.kind] : '';
      setText(parts.name, resident.name);
      const task = resident.ailing ? healthReading(resident) + ' · ' + resident.task : resident.task;
      setText(parts.job, (reaction ? reaction + ' · ' : '') + task + cargo);
      setText(parts.mood, percent(resident.mood)); setText(parts.energy, percent(resident.energy));
    }
    for (const [key, parts] of residentRows) if (!s.residents.some(r => r.id === key)) {
      parts.row.remove(); residentRows.delete(key);
    }
    const deceased = s.deceased || [];
    if (recordedDeaths !== deceased.length) {
      recordedDeaths = deceased.length;
      refs.deceased.hidden = !deceased.length;
      setText(refs['deceased-label'], '离世记录 · ' + deceased.length + ' 位');
      refs['deceased-list'].replaceChildren(...deceased.map(p => element('li', '',
        p.name + ' · ' + worldStamp(p.time) + ' · 因' + (THREATS[p.cause] || '身体衰弱') + '离世')));
    }
  }
  function updateEvents(events) {
    const recent = events.slice(-40), visible = new Set(recent.map(e => e.id));
    for (const [id, row] of journalRows) if (!visible.has(id)) { row.remove(); journalRows.delete(id); }
    for (const e of recent) {
      if (journalRows.has(e.id)) continue;
      const row = element('li', e.weight >= 3 ? 'c-notice' : '');
      row.append(element('time', '', worldStamp(e.time)), element('span', '', e.text));
      refs.events.prepend(row); journalRows.set(e.id, row);
    }
  }
  let currentSettlement, recordCount = -1;
  function update() {
    const s = read(); input.update();
    const playing = !s.ended, exhibit = readExhibit(), lifeElapsed = s.lifeElapsed ?? s.elapsed;
    if (currentSettlement !== s) {
      for (const row of journalRows.values()) row.remove();
      journalRows.clear(); recordCount = -1; recordedDeaths = -1; currentSettlement = s;
    }
    updateNotebook(s.discoveries || []);
    const {day, hour, minute} = worldTime(s.elapsed);
    setText(refs.round, '第 ' + day + ' 天'); setText(refs.clock, doubleDigit(hour) + ':' + doubleDigit(minute));
    setText(refs.season, s.season);
    setText(refs.pause,exhibit.paused?'继续':'暂停');
    setText(refs['speed-readout'], exhibit.paused ? '已暂停' : s.ended ? '本局已结束' : daySpeed(exhibit.rate));
    refs['round-progress'].max = ROUND_SECONDS; refs['round-progress'].value = s.elapsed;
    refs.summary.hidden = !s.ended;
    if (s.ended) {
      setText(refs.ending, s.ending?.title || '聚落志封卷');
      setText(refs['ending-desc'], s.ending?.description || '');
      setText(refs['summary-text'], s.summary);
      const chapters = s.chapters || [];
      refs.records.hidden = !chapters.length;
      if (recordCount !== chapters.length) {
        recordCount = chapters.length;
        refs['chapter-log'].replaceChildren(...chapters.map(e => element('li', '',
          worldStamp(e.due) + '　' + e.title + ' · 取暖 ' + e.visits + ' 次，污染 ' + percent(e.pollution))));
      }
    }
    for (const key of Object.keys(STOCK)) setText(amount[key], Math.floor(s.resources[key]));
    for (const key of Object.keys(OUTPUTS)) setText(outputs[key], s.stats[key] - s.roundStart[key]);
    setText(refs['phase-title'], s.goal.title);
    setText(refs['phase-description'], s.goal.description);
    const next = CHAPTERS[s.stage + 1];
    refs['phase-time'].hidden = !next || s.ended;
    if (next) setText(refs['phase-time'], next.season + '始于' + worldStamp(s.goal.due));
    const patient = s.residents.reduce((worst, p) => p.ailing && (!worst || p.health < worst.health) ? p : worst, null);
    const resident = patient || s.residents.find(p => p.reaction?.until > s.actionElapsed) ||
      (s.residents.length ? s.residents[Math.floor(s.elapsed / 18) % s.residents.length] : null);
    if (resident) {
      const detail = resident.cargo ? '背着 ' + resident.cargo.amount + ' 份' + STOCK[resident.cargo.kind] : '精力 ' + percent(resident.energy);
      const reaction = resident.reaction?.until > s.actionElapsed && RESPONSE[resident.reaction.kind];
      const observation = resident.ailing
        ? [healthReading(resident), !resident.recovering && playing && CARE[resident.threat]].filter(Boolean).join(' · ')
        : (reaction || resident.task) + ' · ' + detail;
      setText(refs['life-now'], resident.name + ' · ' + observation);
    } else setText(refs['life-now'], '聚落里的最后一位居民已经离世。');
    const energy = s.energy;
    const beacons = s.entities.filter(site => site.kind === 'monolith');
    setText(refs['power-state'], beacons.length + ' 座 · ' + (energy.running ? '供能中' : '已停供'));
    setText(refs.demand, percent(energy.demand));
    setText(refs.warmth, percent(energy.warmth));
    setText(refs.pollution, percent(energy.pollution));
    const setting = energy.mode === 'auto' ? '居民随冷暖自己开关巨碑。' :
      energy.mode === 'on' ? '巨碑持续供热，排出的灰会落在附近。' : '碑旁的余温会慢慢散去。';
    const filter = energy.filter > .005 ? '平均滤料余量 ' + percent(energy.filter) + '。' : '';
    const care = energy.pollution > .15
      ? '在碑旁添一处矿脊，居民可采石更换滤料。你也可以用世界球驮石料送到碑脚。'
      : '住处附近的果树、菜圃和送进公仓的粮食都能帮助居民过冬。';
    setText(refs['power-effect'], setting + filter + care);
    let greatestExposure = 0;
    observedCrop = null;
    for (const site of s.entities) {
      if ((site.kind !== 'tree' && site.kind !== 'garden') || (site.life > 0 && site.age >= site.life)) continue;
      const exposure = beaconExposure(s, site);
      if (exposure > greatestExposure) { observedCrop = site; greatestExposure = exposure; }
    }
    refs['inspect-crop'].hidden = !observedCrop;
    if (observedCrop) setText(refs['inspect-crop'], '在地图查看近碑' + KINDS[observedCrop.kind].name +
      ' · 再生速度 ' + percent(cropRegrowthFactor(s, observedCrop)));
    for (const {mode, btn} of powerButtons) {
      btn.disabled = !playing; btn.setAttribute('aria-pressed', String(energy.mode === mode));
    }
    for (const {resource, btn} of priorityButtons) {
      btn.disabled = !playing; btn.setAttribute('aria-pressed', String((s.priority || null) === resource));
    }
    const forming = pendingDrop();
    refs.drop.disabled = refs['exhibit-drop'].disabled = !!forming;
    setText(refs.drop, forming ? '物件成形中 · ' + Math.ceil(forming.remaining) + ' 秒' : '在落点放下物品');
    const simulatedDrop = shape === 'monolith' ? '模拟放下巨碑物块' : '模拟放下一件实物';
    setText(refs['exhibit-drop'], forming ? '物件成形中 · ' + Math.ceil(forming.remaining) + ' 秒' : simulatedDrop);
    const markerStatus = readMonolithStatus();
    setText(refs['monolith-state'], {none:'未登记', sampling:'等待样块', removing:'请移走样块', ready:'已登记'}[markerStatus]);
    refs['register-monolith'].disabled = markerStatus === 'sampling' || markerStatus === 'removing';
    refs['clear-monolith'].disabled = markerStatus === 'none';
    const petWait = Math.max(0, Math.ceil((s.petAfter || 0) - lifeElapsed));
    refs.pet.disabled = !playing || petWait > 0;
    setText(refs.pet, petWait > 0 && playing ? '抚摸 · ' + petWait + ' 秒' : '抚摸');
    refs.sound.setAttribute('aria-pressed', String(isSoundOn()));
    setText(refs.sound, isSoundOn() ? '游戏音效 · 开' : '游戏音效 · 关');
    setText(refs.knowledge, s.resources.knowledge + ' 知识可用');
    for (const {item, need, btn} of techCards) {
      const unlocked = s.tech.includes(item.id), missing = (item.requires || []).filter(id => !s.tech.includes(id));
      const names = missing.map(id => tech.find(t => t.id === id)?.name || id);
      const short = Math.max(0, item.cost - s.resources.knowledge);
      const reason = unlocked ? '' : names.length ? '前置研究 · ' + names.join('、') : short ? '尚需 ' + short + ' 知识' : '';
      setText(need, reason); need.hidden = !reason;
      setText(btn, unlocked ? '已掌握' : '研究'); btn.disabled = unlocked || names.length > 0 || short > 0 || !playing;
    }
    setText(refs.population, s.deceased?.length ? s.residents.length + ' 位在世 · ' + s.deceased.length + ' 位离世' : s.residents.length + ' 位居民');
    if (selectedPage === 'lives') updateResidents(s);
    if (selectedPage === 'desk') { coords(); paint(); }
    if (selectedPage === 'devices') updateExhibit(exhibit, s);
    updateOrb(s);
    setText(refs['ball-status'], s.ended ? '本轮已结束' : s.ball.possessed > 0 ? '操控中 · ' + Math.ceil(s.ball.possessed) + ' 秒' : '自主活动');
    setText(refs['view-help'], s.ball.possessed > 0
      ? '长按／WASD 行走 · 拖动转向 · 轻点／E 互动 · 滚轮／Q 切换 · 右键／空格抚摸 · F 换视角 · Esc 结束操控'
      : playing ? '点击探索画面或「操控世界球」，就能采集、运货和帮助居民。' : '');
    updateEvents(s.events);
  }
  update();
  return {update, notify: showStatus, orbReply: showOrbReply, dispose() {
    input.dispose(); clearTimeout(feedbackTimer); clearTimeout(orbReplyTimer); document.removeEventListener('fullscreenchange', onFull); frame.remove();
  }};
}
