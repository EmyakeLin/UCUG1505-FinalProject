import * as T from 'three';

// The low pallets leave the center of the commons open for residents on foot.
// One wooden billet, rock or fruit represents a small bundle in public storage.
export const SUPPLIES = {
  wood: {x: -.67, z: -.23, angle: -.22, units: 3, max: 18, tint: 0xa47b55},
  stone: {x: .62, z: -.24, angle: .24, units: 2, max: 18, tint: 0x93a4a3},
  food: {x: .12, z: .62, angle: -.19, units: 2, max: 24, tint: 0xe4a258}
};
const WORK = {capacity: 16, reach: .65};
const AIR = {capacity: 100, spanX: 44, spanZ: 34, ceiling: 8};
const TAU = Math.PI * 2;
const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const fract = n => n - Math.floor(n);

function barkGeometry() {
  const g = new T.CylinderGeometry(.077, .087, .58, 8, 1);
  const normals = g.getAttribute('normal'), vertexColors = [];
  const cap = new T.Color(0xe9c198), wood = new T.Color(0xa7794e), dark = new T.Color(0x926d4c);
  for (let i = 0; i < normals.count; i++) {
    const tone = Math.abs(normals.getY(i)) > .8 ? cap : (normals.getZ(i) > .28 ? dark : wood);
    vertexColors.push(tone.r, tone.g, tone.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(vertexColors, 3));
  return g;
}

export function createCommons(scene) {
  const stamp = new T.Object3D(), tint = new T.Color();
  const stoneGeometry = new T.DodecahedronGeometry(1), cube = new T.BoxGeometry(1, 1, 1);
  const flatClay = new T.MeshStandardMaterial({roughness: .96, flatShading: true});
  const bark = new T.MeshStandardMaterial({roughness: .96, vertexColors: true});
  function batch(name, geometry, material, capacity, moving = false) {
    const mesh = new T.InstancedMesh(geometry, material, capacity);
    mesh.name = name;
    // An empty rack or construction site can fill again and must remain
    // visible to the three cameras when its first bounding sphere is empty.
    mesh.frustumCulled = false;
    if (moving) mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.count = 0; scene.add(mesh); return mesh;
  }
  function write(mesh, x, y, z, sx, sy, sz, rx, ry, rz, color) {
    const i = mesh.count++;
    stamp.position.set(x, y, z); stamp.rotation.set(rx, ry, rz); stamp.scale.set(sx, sy, sz);
    stamp.updateMatrix(); mesh.setMatrixAt(i, stamp.matrix);
    if (color !== undefined) mesh.setColorAt(i, tint.setHex(color));
  }
  function changed(mesh) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  const planks = batch('公仓木排', cube, flatClay, 36);
  for (const def of Object.values(SUPPLIES)) {
    for (let i = 0; i < 6; i++) {
      const side = (i - 2.5) * .126;
      write(planks, def.x + side * Math.cos(def.angle), .046, def.z - side * Math.sin(def.angle),
        .116, .078, .66, 0, def.angle, 0, i % 3 === 0 ? 0xbd9969 : 0xd1ad78);
    }
    for (const end of [-1, 1]) {
      write(planks, def.x + end * Math.sin(def.angle) * .29, .096,
        def.z + end * Math.cos(def.angle) * .29, .77, .061, .046, 0, def.angle, 0, 0x927148);
    }
  }
  changed(planks);
  const rimGeometry = new T.TorusGeometry(1, .042, 5, 16);
  const basket = batch('公仓果篮', rimGeometry, flatClay, 3);
  for (let k = 0; k < 3; k++) {
    const size = .29 + k * .022;
    write(basket, SUPPLIES.food.x, .12 + k * .052, SUPPLIES.food.z, size, size, size, Math.PI / 2, 0, 0, 0xad804c);
  }
  changed(basket);

  const stocks = {
    wood: batch('公仓圆木', barkGeometry(), bark, SUPPLIES.wood.max),
    stone: batch('公仓石垛', stoneGeometry, flatClay, SUPPLIES.stone.max),
    food: batch('公仓菌果', new T.IcosahedronGeometry(1, 1), flatClay, SUPPLIES.food.max)
  };
  const amounts = {};
  function restock(resources) {
    for (const [kind, def] of Object.entries(SUPPLIES)) {
      const amount = Math.max(0, resources[kind]);
      const n = Math.min(def.max, Math.ceil(amount / def.units));
      // A full rack consolidates its contents into thicker bundles. The extra
      // height remains bounded so a prosperous depot never blocks the view.
      const capacity = def.max * def.units, excess = Math.max(0, amount - capacity);
      const mesh = stocks[kind];
      mesh.scale.y = 1 + .85 * excess / (excess + capacity);
      mesh.position.y = .09 * (1 - mesh.scale.y);
      if (amounts[kind] === n) continue;
      amounts[kind] = n;
      mesh.count = 0;
      for (let k = 0; k < n; k++) {
        if (kind === 'wood') {
          const tier = Math.floor(k / 3), side = (k % 3 - 1) * .165;
          const a = def.angle + (tier % 2) * Math.PI / 2;
          // Adjacent tiers cross like a working lumber yard.
          write(mesh, def.x + Math.cos(a) * side, .181 + tier * .138, def.z - Math.sin(a) * side,
            1, 1, 1, Math.PI / 2, 0, -a);
        } else if (kind === 'stone') {
          const layer = Math.floor(k / 4), col = k % 2, row = Math.floor(k / 2) % 2;
          write(mesh, def.x + (col - .5) * .28, .2 + layer * .16, def.z + (row - .5) * .27,
            .18, .12, .15, .04 * k, k * 1.8, -.08, k % 3 ? def.tint : 0xb1b4a4);
        } else {
          const layer = Math.floor(k / 7), a = TAU * (k % 7) / 7 + layer * .4;
          const r = (k % 7 === 6 ? 0 : .19) - layer * .009;
          write(mesh, def.x + r * Math.cos(a), .18 + layer * .112, def.z + r * Math.sin(a),
            .09, .102, .085, .12, a, .13, k % 3 ? def.tint : 0xca7d51);
        }
      }
      changed(mesh);
    }
  }

  const timber = batch('居民施工的木料', cube, flatClay, WORK.capacity * 9, true);
  const chipClay=flatClay.clone();chipClay.alphaHash=true;
  const chips = batch('工具削下的碎屑', stoneGeometry, chipClay, WORK.capacity * 7, true);
  function workSites(state, clock, cover) {
    timber.count = 0; chips.count = 0;
    chips.visible=cover<1;
    chipClay.opacity=1-cover;
    let workers = 0;
    for (const p of state.residents) {
      const j = p.job;
      if (!j || !['build', 'salvage', 'repair'].includes(j.activity) || workers >= WORK.capacity) continue;
      const site = j.spot || state.entities.find(e => e.id === j.siteId);
      if (!site) continue;
      workers++;
      const build = j.activity === 'build', repair = j.activity === 'repair';
      const progress = j.duration>0?clamp(1 - j.remaining / j.duration):0;
      const active = Math.hypot(p.x - j.dest.x, p.z - j.dest.z) < WORK.reach;
      if (!build && !active) continue;
      if (build) {
        for (const x of [-.56, .56]) for (const z of [-.47, .47]) {
          const h = .19 + progress * 1.12;
          write(timber, site.x + x, h / 2, site.z + z, .1, h, .1, 0, .12, 0, 0xb88b5d);
        }
        if (progress > .36) {
          for (const z of [-.47,.47]) write(timber, site.x, .16 + progress * 1.03, site.z + z,
            1.26, .105, .13, 0, 0, 0, 0xd7af72);
        }
      }
      // Before an actual repair/dismantling, boards are visible only beside a
      // working resident. This avoids precious stock appearing on a walk there.
      const x = build ? site.x + .84 : p.x, z = build ? site.z + .14 : p.z;
      const boards = build ? Math.max(0, 3 - Math.floor(progress * 3)) : Math.ceil(progress * 3);
      for (let i = 0; i < boards; i++) write(timber, x + .09 * i, .067 + i * .084,
        z + .22, .17, .079, .66, 0, .21 - i * .08, 0, 0xa67955);
      if (!active || state.ended || !chips.visible) continue;
      for (let i = 0; i < 7; i++) {
        const phase = fract(clock * 1.28 + i / 7), a = i * 2.39 + site.x;
        const d = .12 + .47 * phase;
        write(chips, p.x + d * Math.cos(a), .14 + Math.sin(phase * Math.PI) * .29,
          p.z + d * Math.sin(a), .043 * (1 - phase), .024, .062 * (1 - phase), a, a + phase, phase, 0xe0bf83);
      }
    }
    changed(timber); changed(chips);
  }

  const snowMaterial=new T.MeshBasicMaterial({color:0xf8fbf4,transparent:true,opacity:.7,depthWrite:false});
  const flakes=batch('林地细雪',new T.OctahedronGeometry(1),snowMaterial,AIR.capacity,true);
  const seeds=[];
  let seed=0x6dcb72a1;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<AIR.capacity;i++)seeds.push([random(),random(),random(),random()]);
  function snowfall(state,clock){
    const count=Math.round(AIR.capacity*clamp((state.energy.demand-.40)/.60));
    flakes.count=0;flakes.visible=count>0;
    if(!count)return;
    for(let i=0;i<count;i++){
      const [a,b,c,d]=seeds[i];
      const fall=fract(a+clock*(.10+.045*d));
      const x=(b-.5)*AIR.spanX+.45*Math.sin(clock*.32+c*TAU),z=(c-.5)*AIR.spanZ;
      const y=(1-fall)*AIR.ceiling;
      if(y<2.8&&state.entities.some(e=>e.kind==='home'&&e.age<e.life&&
        Math.abs(x-e.x)<2.97&&Math.abs(z-e.z+.35)<3.12))continue;
      const size=.025+.027*d;
      write(flakes,x,y,z,size,size*.78,size,clock*.5+a,0,b*TAU);
    }
    changed(flakes);
  }
  return function update(state, actionTime, clock, cover=0) {
    restock(state.resources);
    workSites(state, actionTime, cover);
    snowfall(state,clock);
  };
}
