import * as T from 'three';
import {GLTFLoader} from 'gltf-loader';
import {mergeGeometries} from 'geometry-utils';
import {createCommons,SUPPLIES} from 'commons';
import {addFieldBoundary} from 'field-boundary';
import {BACKGROUND_FALLOUT,BEACON_RADIUS,BODY_RADIUS,BOUNDS,KINDS,MODEL_SCALE,RESIDENT_RADIUS,TICK_SECONDS,beaconExposure,previousPose} from 'colony';
import {PACE,worldTime} from 'exhibit-clock';

// Distances use the colony's ground units.
const LAND = {width:24,depth:20,edgeSegments:132,meadowSpan:128};
// Layer 0 holds the shared residents, facilities, vegetation and lights.
export const TERRAIN_LAYERS = {exploration:1, exhibition:2};
const PALETTE = {meadow: 0xb6c582, loam: 0xba9069, sand: 0xdec4a0,
  grass: 0x759757, gold: 0xe8ae53, foliage: 0x578768, darkLeaf: 0x386e56, fruit: 0xf0ab66,
  bark: 0x98744f, ink: 0x303c36, eye: 0x263932, orb: 0xdaf5cb, pearl: 0xffefcf};
const SKY={autumn:new T.Color(0xe3dfcd),winter:new T.Color(0xc4d4de),night:new T.Color(0x586c82)};
const TINTS = [0xf3ce98,0xefab94,0xb2d39c,0xc6bcdd,0x9fd1c8,0xf6d479,0xdcacbe,0xc3cddf];
// The original furnishings were authored for a .92-diameter resident. All three
// buildings, including their furniture and openings, use one colony conversion.
const ARCH={
  house:{floor:.12, padTop:.44, padX:2.75, padRows:[2.11,.26,-1.59,-3.44], halfPad:.73,
    halfWidth:4.6, backWall:-5.39, rampStart:4.19, rampEnd:5.39},
  shop:{floor:.15,halfWidth:3.55,halfDepth:3.0525, benchX:-.45,benchZ:-1.67},
  garden:{floor:.14,halfWidth:3.7,halfDepth:3.2}
};
const MOTION={rigRadius:.55,turnRate:14,snapLimit:6.4,eyeOpen:.067};
const unit = new T.Vector3();
const TAU=Math.PI*2;
const clamp01=n=>Math.max(0,Math.min(1,n));
const ease=(rate,dt)=>1-Math.exp(-rate*dt);
const angleDelta=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const matCache = new Map();
function clay(color) {
  if (!matCache.has(color)) matCache.set(color,new T.MeshStandardMaterial({color,roughness:.87}));
  return matCache.get(color);
}
const geo = {
  sphere:new T.SphereGeometry(1,16,12), egg:new T.IcosahedronGeometry(1,1),
  stone:new T.DodecahedronGeometry(1), rod:new T.CylinderGeometry(.8,1,1,8),
  leaf:new T.IcosahedronGeometry(1), circle:new T.CircleGeometry(1,24),
  belt:new T.TorusGeometry(1,.045,7,48), cube:new T.BoxGeometry(1,1,1)
};
const bakedClay=new T.MeshStandardMaterial({vertexColors:true,roughness:.87});
// Fuse rigid pieces in local space. Sway, fruit yield, and all other independently
// moving parts keep their own transforms; adding trees does not multiply each leaf draw.
function bakeChildren(parent){
  const rigid=parent.children.filter(node=>node.isMesh);
  if(rigid.length<2)return null;
  const pieces=rigid.map(mesh=>{
    mesh.updateMatrix();
    const piece=mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry.clone();
    piece.applyMatrix4(mesh.matrix);
    for(const key of Object.keys(piece.attributes))if(key!=='position'&&key!=='normal')piece.deleteAttribute(key);
    const rgb=new Float32Array(piece.attributes.position.count*3);
    for(let i=0;i<rgb.length;i+=3)mesh.material.color.toArray(rgb,i);
    piece.setAttribute('color',new T.BufferAttribute(rgb,3));
    return piece;
  });
  const geometry=mergeGeometries(pieces);
  parent.remove(...rigid);parent.add(new T.Mesh(geometry,bakedClay));return geometry;
}
function part(parent,shape,color,x,y,z,sx,sy=sx,sz=sx) {
  const mesh=new T.Mesh(geo[shape],clay(color));mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);
  parent.add(mesh);return mesh;
}
function seeded(seed) {
  return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296};
}
function identitySeed(id) {
  return Array.from(String(id)).reduce((hash,ch)=>Math.imul(hash,31)+ch.charCodeAt(0)|0,17)>>>0;
}

// A single billboard per resident stays readable from both the top view and
// the eye-level camera. Make the dense centre and broken wisps once on the CPU.
function cloudTexture(seed){
  const side=96,rgba=new Uint8Array(side*side*4),random=seeded(seed);
  const grain=Float32Array.from({length:32*32},()=>random());
  function noise(x,y){
    const ix=Math.floor(x),iy=Math.floor(y);
    const sx=T.MathUtils.smoothstep(x-ix,0,1),sy=T.MathUtils.smoothstep(y-iy,0,1);
    const sample=(i,j)=>grain[(j&31)*32+(i&31)];
    return T.MathUtils.lerp(T.MathUtils.lerp(sample(ix,iy),sample(ix+1,iy),sx),
      T.MathUtils.lerp(sample(ix,iy+1),sample(ix+1,iy+1),sx),sy);
  }
  for(let y=0;y<side;y++)for(let x=0;x<side;x++){
    const u=(x+.5)/side*2-1,v=(y+.5)/side*2-1;
    const mottling=.68*noise(3*u+7,3*v+7)+.23*noise(8*u+11,8*v+11)+.09*noise(19*u,19*v);
    const d=Math.min(Math.hypot((u+.27)*1.28,(v+.08)*1.28)+.03,
      Math.hypot(u*1.22,(v-.12)*1.34),Math.hypot((u-.28)*1.52,(v+.13)*1.72)+.09);
    const density=1-T.MathUtils.smoothstep(d-.32*(mottling-.5),.31,.89);
    const light=.90+.08*mottling+.035*v,offset=(y*side+x)*4;
    rgba[offset]=255*light;rgba[offset+1]=253*light;rgba[offset+2]=248*light;
    rgba[offset+3]=Math.round(250*density);
  }
  const map=new T.DataTexture(rgba,side,side);
  map.colorSpace=T.SRGBColorSpace;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;map.needsUpdate=true;
  return map;
}

async function loadModel(base64,kind) {
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  const {scene}=await new GLTFLoader().parseAsync(bytes.buffer,'');
  scene.updateMatrixWorld(true);
  const parts=[],conductors=[],bounds=new T.Box3();
  // All buildings keep their authored geometry and scale. The old monument's
  // core, conduits and outlets have separate materials that can visibly lose power.
  scene.traverse(node=>{
    if (!node.isMesh) return;
    const source=node.geometry.index?node.geometry.toNonIndexed():node.geometry.clone();
    source.applyMatrix4(node.matrixWorld);
    if (!source.attributes.normal) source.computeVertexNormals();
    const colors=new Float32Array(source.attributes.position.count*3);
    const shade=node.material.color;
    for (let i=0;i<colors.length;i+=3) shade.toArray(colors,i);
    const g=new T.BufferGeometry();
    for (const key of ['position','normal']) g.setAttribute(key,source.attributes[key]);
    g.setAttribute('color',new T.BufferAttribute(colors,3));
    g.computeBoundingBox();bounds.union(g.boundingBox);
    const powered=kind==='monolith'&&/^energy_(?:core|conduit|outlet)/.test(node.material.name);
    (powered?conductors:parts).push(g);
  });
  bounds.getCenter(unit);
  function assemble(pieces){
    const mesh=mergeGeometries(pieces);
    mesh.translate(-unit.x,-bounds.min.y,-unit.z);
    return mesh.scale(MODEL_SCALE,MODEL_SCALE,MODEL_SCALE);
  }
  return {shell:assemble(parts),conductors:conductors.length?assemble(conductors):null,
    height:(bounds.max.y-bounds.min.y)*MODEL_SCALE};
}

function meadowPigment(){
  const size=512,span=LAND.meadowSpan,rand=seeded(82413);
  // Bake independent scales of mottling once. The ground and grass tufts sample
  // the same soil map; linear filtering and mipmaps keep both cameras steady.
  function noise(cells){
    const knots=Float32Array.from({length:cells*cells},rand);
    return (x,z)=>{
      const u=(x/span+4)*cells,v=(z/span+4)*cells,i=Math.floor(u),j=Math.floor(v);
      const col=i%cells,row=j%cells,right=(col+1)%cells,back=(row+1)%cells;
      const fx=u-i,fz=v-j,s=fx*fx*(3-2*fx),t=fz*fz*(3-2*fz);
      const a=knots[row*cells+col],b=knots[back*cells+col];
      return (a+(knots[row*cells+right]-a)*s)*(1-t)+(b+(knots[back*cells+right]-b)*s)*t;
    };
  }
  const broad=noise(14),grass=noise(37),soil=noise(23),crumb=noise(85),fleck=noise(171);
  const rgba=new Uint8Array(size*size*4);
  for(let row=0;row<size;row++)for(let col=0;col<size;col++){
    const x=((col+.5)/size-.5)*span,z=((row+.5)/size-.5)*span;
    const mottling=broad(x,z),grain=crumb(x,z);
    const u=x+3.2*(mottling-.5),v=z+2.6*(broad(x+28,z-5)-.5);
    const turf=.55*mottling+.35*grass(u,v)+.10*grain;
    const exposure=.61*soil(u,v)+.25*grass(u+7,v-13)+.14*grain;
    const off=(row*size+col)*4;
    rgba[off]=Math.round(255*clamp01(.5+(turf-.5)*1.45));
    rgba[off+1]=Math.round(255*T.MathUtils.smoothstep(exposure,.57,.71));
    rgba[off+2]=Math.round(255*(.58*grain+.42*fleck(u,v)));
    rgba[off+3]=Math.round(255*rand());
  }
  const map=new T.DataTexture(rgba,size,size);
  map.wrapS=map.wrapT=T.RepeatWrapping;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;map.needsUpdate=true;
  return {map,soilAt(x,z){
    const col=Math.floor((x/span+.5)*size),row=Math.floor((z/span+.5)*size);
    return rgba[(row*size+col)*4+1]/255;
  }};
}

function grassClump(){
  const verts=[],normals=[];
  const bladeMat=new T.Triangle(),normal=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  function triangle(p,q,r){
    verts.push(...p,...q,...r);
    bladeMat.set(a.fromArray(p),b.fromArray(q),c.fromArray(r)).getNormal(normal);
    for(let i=0;i<3;i++)normals.push(normal.x,normal.y,normal.z);
  }
  for(let i=0;i<5;i++){
    const angle=i*2.4,dx=Math.cos(angle),dz=Math.sin(angle),side=.032+(i%2)*.012;
    const x=dx*.07,z=dz*.07,h=.12+(i%3)*.04,lean=.08+(i%3)*.023;
    const left=[x-dz*side,0,z+dx*side],right=[x+dz*side,0,z-dx*side];
    const ridge=[x+dx*.035,h*.55,z+dz*.035],tip=[x+dx*lean,h,z+dz*lean];
    triangle(left,ridge,tip);triangle(ridge,right,tip);triangle(left,right,ridge);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  return geometry;
}

function landscape(scene) {
  const n=LAND.edgeSegments, boundary=[];
  for(let i=0;i<n;i++){
    const a=i/n*Math.PI*2, c=Math.cos(a), s=Math.sin(a), wobble=1+.014*Math.sin(a*11)+.009*Math.cos(a*17);
    boundary.push([Math.sign(c)*Math.abs(c)**.34*LAND.width*wobble,Math.sign(s)*Math.abs(s)**.34*LAND.depth*wobble]);
  }
  function ring(scale,y,nextScale,nextY,color){
    const verts=[];
    for(let i=0;i<n;i++){
      const a=boundary[i],b=boundary[(i+1)%n];
      const xyz=(p,k,h)=>[p[0]*k,h,p[1]*k];
      verts.push(...xyz(a,scale,y),...xyz(b,scale,y),...xyz(b,nextScale,nextY),
        ...xyz(a,scale,y),...xyz(b,nextScale,nextY),...xyz(a,nextScale,nextY));
    }
    const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(verts,3));
    geometry.computeVertexNormals();const material=new T.MeshStandardMaterial({color,side:T.DoubleSide,flatShading:true});
    const edge=new T.Mesh(geometry,material);
    edge.layers.set(TERRAIN_LAYERS.exploration);scene.add(edge);
  }
  ring(1,0,1.016,-.23,PALETTE.grass);ring(1.016,-.23,1.034,-1.06,PALETTE.loam);ring(1.034,-1.06,1.10,-1.60,PALETTE.sand);
  const polygon=new T.Shape(boundary.map(([x,z])=>new T.Vector2(x,-z)));
  const ground=new T.Mesh(new T.ShapeGeometry(polygon),clay(PALETTE.meadow));
  ground.layers.set(TERRAIN_LAYERS.exploration);ground.rotation.x=-Math.PI/2;scene.add(ground);
  const pigment=meadowPigment();
  const frost={value:0},warmth={value:0},pollution={value:0};
  // All four ground materials and both displays share one spatial heat/fallout map.
  // Only the position of a beacon changes its footprint on this map.
  const resolution=128,margin=BEACON_RADIUS+KINDS.monolith.radius+1;
  const left=BOUNDS.minX-margin,near=BOUNDS.minZ-margin;
  const width=BOUNDS.maxX-BOUNDS.minX+2*margin,depth=BOUNDS.maxZ-BOUNDS.minZ+2*margin;
  const pixels=new Uint8Array(resolution*resolution);
  const reachMap=new T.DataTexture(pixels,resolution,resolution,T.RedFormat);
  reachMap.minFilter=reachMap.magFilter=T.LinearFilter;
  const fieldBounds={value:new T.Vector4(left,near,1/width,1/depth)};
  let previousLayout=null;
  // The ground and grass use the same falloff as the residents. Heat fades
  // with the warmth stored in the ground. Deposits linger until it is clean.
  function fieldMaterial(color,meadow=false){
    const material=new T.MeshStandardMaterial({color,roughness:1});
    if(meadow)material.defines.MEADOW_SURFACE=1;
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{fieldFrost:frost,fieldWarmth:warmth,fieldPollution:pollution,
        fieldSources:{value:reachMap},fieldBounds,backgroundFallout:{value:BACKGROUND_FALLOUT},
        meadowPigment:{value:pigment.map},meadowSpan:{value:LAND.meadowSpan},
        walkBounds:{value:new T.Vector4(BOUNDS.minX,BOUNDS.minZ,BOUNDS.maxX,BOUNDS.maxZ)}});
      shader.vertexShader='varying vec2 vField;\n'+shader.vertexShader.replace('#include <begin_vertex>',[
        '#include <begin_vertex>',
        'vec4 fieldVertex=vec4(transformed,1.);',
        '#ifdef USE_INSTANCING',
        'fieldVertex=instanceMatrix*fieldVertex;',
        '#endif',
        'vField=(modelMatrix*fieldVertex).xz;'
      ].join('\n'));
      shader.fragmentShader='varying vec2 vField;\nuniform float fieldFrost,fieldWarmth,fieldPollution,backgroundFallout,meadowSpan;\nuniform sampler2D fieldSources,meadowPigment;\nuniform vec4 fieldBounds,walkBounds;\n'+
        shader.fragmentShader.replace('#include <color_fragment>',[
          '#include <color_fragment>',
          'vec4 pasture=texture2D(meadowPigment,vField/meadowSpan+.5);',
          'float fieldPatch=pasture.b*2.-1.;',
          '#ifdef MEADOW_SURFACE',
          'vec2 outside=max(walkBounds.xy-vField,vField-walkBounds.zw);',
          'float wild=smoothstep(0.,4.,max(outside.x,outside.y)+fieldPatch*.65);',
          'float loose=texture2D(meadowPigment,vec2(vField.x*.028+vField.y*.013,vField.y*.028-vField.x*.013)).a;',
          'float sod=smoothstep(.08,.92,pasture.r-.10*wild);',
          'vec3 turf=mix(vec3(.133,.258,.102),vec3(.410,.505,.215),sod);',
          'vec3 earth=mix(vec3(.320,.192,.103),vec3(.565,.371,.192),pasture.b);',
          'float gaps=clamp(pasture.g*(1.0-.23*wild)+(loose-.5)*.13,0.,1.);',
          'diffuseColor.rgb=mix(turf,earth,gaps)*(.952+.072*loose+.047*fieldPatch);',
          '#endif',
          'float reach=texture2D(fieldSources,(vField-fieldBounds.xy)*fieldBounds.zw).r;',
          'float dust=clamp(fieldPollution*mix(backgroundFallout,1.,reach)*(1.05+.24*fieldPatch),0.,1.);',
          'float ice=clamp((fieldFrost-.12)*1.15*(1.-.92*reach*fieldWarmth)*(1.+.22*fieldPatch),0.,1.);',
          'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72,.83,.86),ice*.87);',
          'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.146,.129,.111)*(.9+.18*pasture.b),dust*.88);'
        ].join('\n'));
    };
    return material;
  }
  ground.material=fieldMaterial(PALETTE.meadow,true);
  // Both exhibition lenses look onto one continuous meadow at the playable surface.
  const meadow=new T.Mesh(new T.PlaneGeometry(4096,4096),ground.material);
  meadow.layers.set(TERRAIN_LAYERS.exhibition);meadow.rotation.x=-Math.PI/2;scene.add(meadow);
  const plain=new T.Mesh(new T.PlaneGeometry(380,380),fieldMaterial(0xb0b899));
  plain.layers.set(TERRAIN_LAYERS.exploration);plain.rotation.x=-Math.PI/2;plain.position.y=-1.61;scene.add(plain);
  const rand=seeded(8143), stamp=new T.Object3D();
  const clump=grassClump(),grassMat=fieldMaterial(0xffffff);grassMat.side=T.DoubleSide;
  const pasture=[],fringe=[];
  const stalks=[0x80935d,0x92aa68,0xa6b579,0x929e66,0xb9b37c].map(c=>new T.Color(c));
  for(let i=0;i<1700;i++){
    const x=T.MathUtils.lerp(BOUNDS.minX-12,BOUNDS.maxX+12,rand());
    const z=T.MathUtils.lerp(BOUNDS.minZ-12,BOUNDS.maxZ+12,rand());
    const outside=Math.max(BOUNDS.minX-x,x-BOUNDS.maxX,BOUNDS.minZ-z,z-BOUNDS.maxZ);
    const wild=T.MathUtils.smoothstep(outside,0,4);
    if(rand()>(.52+.30*wild)*(1-.94*pigment.soilAt(x,z)))continue;
    const count=1+Math.floor(rand()*(2+wild));
    for(let j=0;j<count;j++){
      const px=x+(rand()-.5)*.52,pz=z+(rand()-.5)*.52;
      if(Math.abs(px)<1.65&&Math.abs(pz)<1.65)continue;
      const tuft={x:px,z:pz,size:(.70+.55*rand())*(1+.27*wild),angle:rand()*TAU,tint:stalks[Math.floor(rand()*stalks.length)]};
      (outside<1?pasture:fringe).push(tuft);
    }
  }
  function plant(tufts,exhibitionOnly){
    const mesh=new T.InstancedMesh(clump,grassMat,tufts.length);
    if(exhibitionOnly)mesh.layers.set(TERRAIN_LAYERS.exhibition);
    scene.add(mesh);
    return sites=>{
      let count=0;
      for(const tuft of tufts){
        if(sites.some(e=>Math.abs(tuft.x-e.x)<KINDS[e.kind].width/2+.10&&Math.abs(tuft.z-e.z)<KINDS[e.kind].depth/2+.10))continue;
        stamp.position.set(tuft.x,.005,tuft.z);stamp.rotation.set(0,tuft.angle,0);stamp.scale.setScalar(tuft.size);
        stamp.updateMatrix();mesh.setMatrixAt(count,stamp.matrix);mesh.setColorAt(count,tuft.tint);count++;
      }
      mesh.count=count;mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
      mesh.computeBoundingSphere();
    };
  }
  const plantPasture=plant(pasture,false);
  plant(fringe,true)([]); // Beyond the playable plateau only the exhibition has a meadow.
  let clearedFootprints=null;
  // The hills enclose the plateau in the eye-level view.
  const hills=new T.InstancedMesh(geo.egg,clay(0x94b9a3),24);
  hills.layers.set(TERRAIN_LAYERS.exploration);
  for(let i=0;i<hills.count;i++){
    const a=i/hills.count*Math.PI*2,r=76+rand()*16;
    stamp.position.set(r*Math.sin(a),-6,r*Math.cos(a));stamp.rotation.set(0,a,0);
    stamp.scale.set(9+rand()*12,7+rand()*8,11);stamp.updateMatrix();hills.setMatrixAt(i,stamp.matrix);
  }
  scene.add(hills);
  return function updateField(state){
    const energy=state.energy;
    frost.value=energy.demand;warmth.value=energy.warmth;pollution.value=energy.pollution;
    const cleared=state.entities.filter(e=>KINDS[e.kind].width&&(!e.life||e.age<e.life));
    const footprints=cleared.map(e=>e.id+':'+e.x+','+e.z).join('|');
    if(clearedFootprints!==footprints){clearedFootprints=footprints;plantPasture(cleared);}
    const beacons=state.entities.filter(e=>e.kind==='monolith');
    const layout=beacons.map(e=>[e.x,e.z,e.radius].join(',')).join('|');
    if(layout===previousLayout)return;
    previousLayout=layout;
    const point={x:0,z:0};
    for(let row=0;row<resolution;row++){
      point.z=near+(row+.5)*depth/resolution;
      for(let col=0;col<resolution;col++){
        point.x=left+(col+.5)*width/resolution;
        pixels[row*resolution+col]=Math.round(255*beaconExposure(state,point,beacons));
      }
    }
    reachMap.needsUpdate=true;
  };
}

function creature(group,worldBall,tint) {
  const body=new T.Group();group.add(body);
  const skin=part(body,'sphere',tint,0,0,0,MOTION.rigRadius);
  const face=worldBall?body:new T.Group();
  if(face!==body)body.add(face);
  const eyes=[];
  for(const side of [-1,1]){
    const eye=part(face,'sphere',PALETTE.eye,side*.165,.055,.519,.042,MOTION.eyeOpen,.03);
    eyes.push(eye);
    part(face,'sphere',0xe3a591,side*.27,-.06,.455,.074,.028,.026);
  }
  const mouth=part(face,'sphere',0x805b50,0,-.072,.548,.043,.021,.017);
  if(worldBall){
    const band=part(body,'belt',0xb49152,0,.02,0,.55);band.rotation.x=1.23;band.rotation.z=.35;
    const sprout=part(body,'leaf',0x77a879,.062,.55,0,.079,.13,.05);sprout.rotation.z=-.6;
    part(body,'leaf',PALETTE.gold,-.071,.54,.015,.074,.095,.05).rotation.z=.67;
    skin.material=skin.material.clone();skin.material.emissive.setHex(0x598a60);
  }
  return {body,face,skin,eyes,mouth};
}

function cargoPack(parent){
  const group=new T.Group();
  parent.add(group);group.position.set(0,.13,-.54);
  const wood=part(group,'rod',PALETTE.bark,0,-.03,0,.16,.76,.16);
  wood.rotation.z=Math.PI/2;
  const stone=part(group,'stone',0x94a8a1,0,0,0,.29,.21,.20);
  const food=part(group,'egg',PALETTE.fruit,0,.02,0,.24);
  return {group,items:{wood,stone,food}};
}
function displayCargo(pack,kind){
  pack.group.visible=Object.hasOwn(pack.items,kind);
  if(pack.group.visible)for(const [type,item] of Object.entries(pack.items))item.visible=type===kind;
}

function groundSample(out,actor,state){
  const prev=previousPose(actor);
  const interpolate=prev&&!state.ended&&Math.hypot(actor.x-prev.x,actor.z-prev.z)<MOTION.snapLimit*TICK_SECONDS;
  // Interpolate only between reached simulation positions. Sampling carry after a
  // frame stall still uses the last two fixed ticks and never predicts through a wall.
  const t=interpolate?clamp01(state.actionCarry/TICK_SECONDS):1;
  out.x=interpolate?T.MathUtils.lerp(prev.x,actor.x,t):actor.x;
  out.z=interpolate?T.MathUtils.lerp(prev.z,actor.z,t):actor.z;
  out.heading=interpolate?prev.heading+angleDelta(prev.heading,actor.heading)*t:actor.heading;
  return out;
}
function floorHeight(p,sites){
  let floor=0;
  for(const e of sites){
    if(e.life>0&&e.age>=e.life)continue;
    const x=(p.x-e.x)/MODEL_SCALE,z=(p.z-e.z)/MODEL_SCALE;
    if(e.kind==='home'){
      const h=ARCH.house;
      if(Math.abs(x)>h.halfWidth||z<h.backWall||z>h.rampEnd)continue;
      if(z>h.rampStart){
        if(Math.abs(x)<1.5)floor=Math.max(floor,h.floor*(h.rampEnd-z)/(h.rampEnd-h.rampStart));
        continue;
      }
      floor=Math.max(floor,h.floor);
      const side=Math.abs(Math.abs(x)-h.padX);
      if(side>=h.halfPad)continue;
      for(const bedZ of h.padRows){
        const edge=Math.max(side,Math.abs(z-bedZ));
        const rise=clamp01((h.halfPad-edge)/.20);
        floor=Math.max(floor,h.floor+(h.padTop-h.floor)*rise);
      }
    }else {
      const room=e.kind==='workshop'?ARCH.shop:e.kind==='garden'?ARCH.garden:null;
      if(room&&Math.abs(x)<room.halfWidth&&Math.abs(z)<room.halfDepth)
        floor=Math.max(floor,room.floor);
    }
  }
  return floor*MODEL_SCALE;
}

// One gesture with a quiet interval before and after it. This keeps the reach,
// weight transfer and release distinct even on a long job at the same spot.
function gesture(t,start,end){
  if(t<=start||t>=end)return 0;
  return Math.sin(Math.PI*(t-start)/(end-start))**2;
}
function residentPose(v,p,state,sound,clock,dt){
  const loc=groundSample(v.sample,p,state);
  const dist=Math.hypot(loc.x-v.root.position.x,loc.z-v.root.position.z);
  const travel=dt>0&&!state.ended&&dist<MOTION.snapLimit*dt?dist:0;
  const speed=dt>0?travel/dt:0,load=!!p.cargo;
  // A pace is measured on the ground. Start, stop, blocked paths and different
  // frame rates all move the character through the same fraction of a stride.
  v.gait+=travel*TAU/(v.stepLength*(load?.93:1));
  v.stride+=(clamp01(speed/1.8)-v.stride)*ease(speed>.15?5:8,dt);
  const stride=v.stride,step=(.5-.5*Math.cos(v.gait))**2;
  const rock=Math.sin(v.gait*.5)*stride;
  const breath=Math.sin(clock*v.breathRate+v.phase);
  let lift=step*stride*(load?.065:.16);
  let stretch=(step-.36)*stride*(load?.070:.11)+breath*.024+(sound?.active?sound.low*.022:0);
  let pitch=(load?-.11:.08)*stride,roll=rock*(load?.065:.12);
  let eye=1,mouth=.021;

  const j=p.job;
  const working=j&&!j.via?.length&&!state.ended&&speed<.15&&
    (j.remaining<j.duration||Math.hypot(loc.x-j.dest.x,loc.z-j.dest.z)<.32);
  if(v.job!==j){v.job=j;v.workDuration=j?.duration??j?.remaining??0;}
  let target=null;
  if(working){
    const progress=Math.max(0,v.workDuration-j.remaining)+state.actionCarry;
    const phase=(progress/v.workPeriod)%1;
    const site=j.siteId?state.entities.find(s=>s.id===j.siteId):null;
    target=j.spot||site;
    switch(j.activity){
      case 'build': case 'salvage': case 'repair':{
        const windup=gesture(phase,.03,.54),press=gesture(phase,.48,.85);
        pitch+=-.16*windup+.43*press;stretch+=.06*windup-.15*press;break;
      }
      case 'gather':{
        const reach=gesture(phase,.04,.66),tug=gesture(phase,.56,.95);
        const overhead=site?.kind==='tree'&&j.resource==='food';
        pitch+=(overhead?-.28:.36)*reach-.19*tug;stretch+=.09*reach-.10*tug;roll+=.11*tug;break;
      }
      case 'eat':{
        const bite=gesture(phase,.03,.39),chew=gesture(phase,.48,.78);
        pitch+=.12+.17*bite;mouth+=.026*bite+.014*chew;break;
      }
      case 'rest':case 'camp':
        target=null;stretch-=.21;roll-=.13;eye=.12;break;
      case 'warm':
        // Rest beside a real outlet. The resident gradually uncurls as it recovers.
        stretch-=.13*(1-p.energy);pitch-=.12;roll+=breath*.035;eye*=.77;break;
      case 'study':
        if(site)target={x:site.x+ARCH.shop.benchX*MODEL_SCALE,z:site.z+ARCH.shop.benchZ*MODEL_SCALE};
        pitch+=.21+.11*gesture(phase,.25,.73);roll+=.06*Math.sin(phase*TAU);break;
      case 'visit':{
        let nearest=3;
        target=null;
        for(const friend of state.residents){
          const d=Math.hypot(loc.x-friend.x,loc.z-friend.z);
          if(friend!==p&&d<nearest){target=friend;nearest=d;}
        }
        if(target){const nod=gesture(phase,.14,.58);pitch+=.15*nod;mouth+=.014*nod;}
        break;
      }
      case 'service':{
        const press=gesture(phase,.08,.85);
        pitch+=.12+.25*press;stretch-=.12*press;break;
      }
      case 'deliver':pitch+=.32;stretch-=.12;break;
    }
  }
  const reaction=p.reaction;
  const noticing=!!reaction&&!state.ended&&clock<reaction.until;
  const age=noticing?Math.max(0,clock-reaction.started):0;
  if(noticing){
    target=reaction;
    const settle=gesture(age,.06,.94);
    switch(reaction.kind){
      case 'sound': case 'deadline':{
        const brace=gesture(age,0,.21),rise=gesture(age,.15,.64);
        stretch+=-.09*brace+.07*rise;lift+=.19*rise;pitch-=.16*settle;eye+=.33*settle;break;
      }
      case 'pet':stretch-=.14*settle;roll+=.21*settle;eye-=.65*settle;break;
      case 'withdraw':
        stretch-=.15*settle;pitch-=.19*settle;eye*=1-.55*settle;break;
      case 'gift':stretch+=.07*settle;pitch-=.20*settle;eye+=.22*settle;break;
    }
  }
  const heading=loc.heading??v.facing;
  let desiredBody=heading,desiredLook=heading;
  if(target&&Math.hypot(target.x-loc.x,target.z-loc.z)>.06){
    desiredLook=Math.atan2(target.x-loc.x,target.z-loc.z);
    if(noticing&&reaction.kind==='withdraw'){
      const side=angleDelta(heading,desiredLook)>=0?-1:1;
      desiredLook=heading+side*.82;
    }
    if(!noticing||age>.17){
      const offset=angleDelta(heading,desiredLook);
      const maxTurn=speed>.15?.18:Math.PI;
      desiredBody=heading+T.MathUtils.clamp(offset,-maxTurn,maxTurn);
    }
  }else if(!working&&!state.ended){
    const interval=(clock/v.glancePeriod+v.phase)%1;
    desiredLook+=v.glanceSide*.48*gesture(interval,.06,.49)*(1-stride*.7);
  }
  const turn=angleDelta(v.facing,desiredBody)*ease(5,dt);
  v.facing+=T.MathUtils.clamp(turn,-3.8*dt,3.8*dt);
  const look=T.MathUtils.clamp(angleDelta(v.facing,desiredLook),-.78,.78);
  v.face.rotation.y+=(look-v.face.rotation.y)*ease(noticing?15:7,dt);
  v.root.position.set(loc.x,floorHeight(loc,state.entities),loc.z);v.root.rotation.y=v.facing;

  // Exhaustion belongs to the individual; residents end the winter in different states.
  const fatigue=clamp01((.34-p.energy)/.34);
  stretch-=.09*fatigue;pitch+=.09*fatigue;eye*=1-.25*fatigue;
  if(p.ailing){
    const weakness=1-clamp01(p.health??1);
    lift*=1-.65*weakness;stretch-=.13+.09*weakness;roll-=.09+.11*weakness;eye*=.5-.28*weakness;
  }
  // Work ends, a load changes hands, or a visitor leaves. Ease out of the
  // previous balance without moving the feet or advancing their walk cycle.
  const blend=ease(11,dt),radius=RESIDENT_RADIUS/MOTION.rigRadius;
  v.height+=(1+stretch-v.height)*blend;v.lift+=(lift-v.lift)*blend;
  const wide=radius/Math.sqrt(v.height);
  v.body.scale.set(wide,radius*v.height,wide);v.body.position.y=RESIDENT_RADIUS*(v.height+v.lift);
  v.body.rotation.x+=(pitch-v.body.rotation.x)*blend;v.body.rotation.z+=(roll-v.body.rotation.z)*blend;
  v.mouth.scale.y+=(mouth-v.mouth.scale.y)*blend;
  v.eyeOpen+=(eye-v.eyeOpen)*blend;
  if(v.blinkAt===null)v.blinkAt=clock+.8+v.random()*3;
  const blinkAge=clock-v.blinkAt,blinkDuration=.18;
  const eyelid=1-.92*gesture(blinkAge,0,blinkDuration);
  if(blinkAge>=blinkDuration)v.blinkAt=clock+2.7+v.random()*2.8;
  for(const pupil of v.eyes)pupil.scale.y=MOTION.eyeOpen*v.eyeOpen*eyelid;
  v.contact.scale.set(RESIDENT_RADIUS*(1-v.lift*.20),RESIDENT_RADIUS*(.80-v.lift*.16),1);
  displayCargo(v.pack,p.cargo?.kind);
}
function tree(group,rand){
  part(group,'rod',PALETTE.bark,0,.73,0,.25,1.5,.23);
  for(const s of [-1,1])part(group,'rod',PALETTE.bark,s*.29,1.36,0,.13,.85,.14).rotation.z=-s*.66;
  const leaves=new T.Group();group.add(leaves);
  for(let i=0;i<6;i++){
    const a=i*2.4,r=i===0?0:.62;
    const crown=part(leaves,'egg',i%2?PALETTE.foliage:0x78a16e,Math.cos(a)*r,1.9+(i===0?.55:rand()*.28),Math.sin(a)*r,.88,.88+rand()*.22,.86);crown.rotation.y=a;
  }
  const fruit=new T.Group();leaves.add(fruit);
  for(let i=0;i<8;i++){
    const a=i*2.4;part(fruit,'sphere',PALETTE.fruit,Math.cos(a)*1.04,1.69+rand()*.53,Math.sin(a)*1.04,.13);
  }
  const baked=[bakeChildren(group),bakeChildren(leaves),bakeChildren(fruit)];
  const leafMaterial=bakedClay.clone();
  leaves.children.find(n=>n.isMesh).material=leafMaterial;
  return {leaves,fruit,baked,leafMaterial};
}
function grazer(group){
  const body=new T.Group();group.add(body);
  part(body,'egg',0xe9c9a0,0,.52,0,.47,.40,.63);
  part(body,'egg',0x997557,0,.70,.53,.29,.28,.32);
  for(const s of [-1,1]){
    part(body,'leaf',0x8d6a50,s*.22,.99,.45,.085,.23,.09).rotation.z=-s*.3;
    part(body,'sphere',PALETTE.ink,s*.138,.75,.782,.035);
    for(const z of [-.3,.31])part(body,'rod',0x826950,s*.23,.22,z,.074,.41,.075);
  }
  return {body,baked:[bakeChildren(body)]};
}

export async function createDiorama(models){
  const scene=new T.Scene();scene.background=new T.Color(0xd3e3ce);scene.fog=new T.FogExp2(0xd3e3ce,.009);
  const hemi=new T.HemisphereLight(0xfff4d9,0xa7b99b,2.15);scene.add(hemi);
  const sun=new T.DirectionalLight(0xffe4b6,2.05);sun.position.set(-16,27,-11);scene.add(sun);
  const updateField=landscape(scene);
  addFieldBoundary(scene,BOUNDS,geo.stone,seeded(1729));
  const updateCommons=createCommons(scene);
  const templates=Object.fromEntries(await Promise.all(Object.entries(models).map(async ([kind,data])=>[kind,await loadModel(data,kind)])));
  // The fruit trees grow to 3.55 units; imported buildings keep their authored heights.
  const overviewHeight=Math.max(3.55,...Object.values(templates).map(model=>model.height));
  const modelMaterial=new T.MeshStandardMaterial({vertexColors:true,roughness:.9});
  const shadowMat=new T.MeshBasicMaterial({color:0x50623c,transparent:true,opacity:.18,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1});
  function shadow(group,r){
    const shade=new T.Mesh(geo.circle,shadowMat);
    shade.rotation.x=-Math.PI/2;shade.position.set(.13,.018,.09);shade.scale.set(r,r*.82,1);group.add(shade);return shade;
  }
  let cloudCover=0;
  const residentShading=new Map(),contactShading=shadowMat.clone();
  function fadeWithResidents(group){
    group.traverse(mesh=>{
      if(!mesh.isMesh)return;
      const original=mesh.material;
      if(!residentShading.has(original)){
        // Dither the opaque surfaces together, preserving depth order between
        // the face and the skin. Props that use the original clay stay solid.
        const material=original.clone();material.alphaHash=true;material.opacity=1-cloudCover;
        residentShading.set(original,material);
      }
      mesh.material=residentShading.get(original);
    });
  }
  const cloudMaps=[177,491,813].map(cloudTexture),mistLight=new T.Color(0xfff8e5);
  function mist(group,radius,tint,seed){
    const material=new T.SpriteMaterial({map:cloudMaps[seed%cloudMaps.length],transparent:true,depthWrite:false});
    material.color.setHex(tint).lerp(mistLight,.40);
    const sprite=new T.Sprite(material);sprite.name='加速时的雾晕';
    sprite.position.y=radius*1.07;sprite.scale.set(radius*4.45,radius*3.25,1);
    group.add(sprite);return sprite;
  }
  function updateMist(cloud,body,contact,clock,phase){
    cloud.visible=cloudCover>0;
    cloud.material.opacity=cloudCover;
    body.visible=contact.visible=cloudCover<1;
    if(cloud.visible){
      cloud.material.rotation=.105*Math.sin(clock*.58+phase);
    }
  }
  const actors=new Map(), props=new Map();
  const orb=new T.Group();scene.add(orb);
  const orbContact=shadow(orb,BODY_RADIUS.ball);orbContact.material=contactShading;
  const ball=creature(orb,true,PALETTE.orb);
  const ballPack=cargoPack(ball.body), handoff=cargoPack(scene), packPosition=new T.Vector3();
  fadeWithResidents(ball.body);fadeWithResidents(handoff.group);
  const orbMist=mist(orb,BODY_RADIUS.ball,PALETTE.orb,17);
  ballPack.group.name='世界球背负的物资';handoff.group.name='正在递送的物资';
  handoff.group.scale.setScalar(BODY_RADIUS.ball/MOTION.rigRadius);
  let orbWalking=0,orbGait=0,orbBreath=0;
  const orbGround={x:0,z:0};
  function carryCargo(b,state,action,phase){
    const picking=action?.kind?.startsWith('gather');
    const transferring=cloudCover<1&&phase<1&&Object.hasOwn(handoff.items,action?.resource)&&
      (picking||action.kind==='craft'||action.kind==='unload'||action.kind==='serviceFilter'||action.kind==='feedResident');
    displayCargo(ballPack,picking&&transferring?null:b.cargo?.kind);
    displayCargo(handoff,transferring?action.resource:null);
    if(!transferring)return;
    const site=state.entities.find(e=>e.id===action.targetId);
    const pallet=action.kind==='unload'?SUPPLIES[action.resource]:null;
    let x=action.x,z=action.z,y=.42;
    if(pallet){x=pallet.x;z=pallet.z;}
    if(action.kind==='feedResident'){
      const recipient=state.residents.find(p=>p.id===action.targetId);
      if(recipient){x=recipient.x;z=recipient.z;}
      y=floorHeight({x,z},state.entities)+RESIDENT_RADIUS;
    }
    if(action.kind==='serviceFilter'&&site){
      // The original south outlet sits low on the front face of the pedestal.
      x=site.x+.35*MODEL_SCALE;z=site.z+1.42*MODEL_SCALE;y=.37*MODEL_SCALE;
    }else if(action.kind==='craft'&&site){
      x=site.x+ARCH.shop.benchX*MODEL_SCALE;z=site.z+ARCH.shop.benchZ*MODEL_SCALE;y=.82;
    }else if(picking&&site?.kind==='tree'){
      const angle=Math.atan2(b.x-site.x,b.z-site.z);
      x=site.x+Math.sin(angle)*.9;z=site.z+Math.cos(angle)*.9;
      y=action.resource==='food'?1.82:.93;
    }
    ballPack.group.getWorldPosition(packPosition);
    const slide=T.MathUtils.smoothstep(phase,0,1),towardPack=picking?slide:1-slide;
    handoff.group.position.set(T.MathUtils.lerp(x,packPosition.x,towardPack),
      T.MathUtils.lerp(y,packPosition.y,towardPack)+.18*Math.sin(Math.PI*phase),
      T.MathUtils.lerp(z,packPosition.z,towardPack));
    handoff.group.rotation.y=orb.rotation.y;
  }
  function spawnResident(p){
    const root=new T.Group();root.name=p.id;scene.add(root);const contact=shadow(root,RESIDENT_RADIUS);
    contact.material=contactShading;
    root.position.set(p.x,0,p.z);
    const seed=identitySeed(p.id),tint=p.color??TINTS[seed%TINTS.length],avatar=creature(root,false,tint);
    const pack=cargoPack(avatar.body);
    fadeWithResidents(avatar.body);
    const cloud=mist(root,RESIDENT_RADIUS,tint,seed);
    const random=seeded(Math.imul(seed,0x9e3779b1)),phase=random()*TAU;
    return {root,contact,cloud,sample:{x:p.x,z:p.z},facing:p.heading||0,stride:0,gait:phase,
      random,phase,stepLength:1.36+random()*.16,workPeriod:1.48+random()*.43,
      breathRate:1.85+random()*.52,glancePeriod:4.2+random()*2,glanceSide:random()<.5?-1:1,
      height:1,lift:0,eyeOpen:1,blinkAt:null,job:null,workDuration:0,pack,...avatar};
  }
  function spawnEntity(p){
    const root=new T.Group();scene.add(root);shadow(root,p.radius||1);
    const visual=new T.Group();root.add(visual);
    const rand=seeded(identitySeed(p.id));
    let details={};
    if(templates[p.kind]){
      const model=templates[p.kind];
      const shell=new T.Mesh(model.shell,modelMaterial.clone());visual.add(shell);details.shell=shell;
      if(model.conductors){
        const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.55,emissive:0x72c1b2});
        const channels=new T.Mesh(model.conductors,material);
        channels.name='巨碑的能量核心与四向导管';visual.add(channels);details.channels=channels;
        const filter=new T.Group();filter.name='接驳口的石质滤料';visual.add(filter);
        filter.position.set(.35*MODEL_SCALE,.25*MODEL_SCALE,1.45*MODEL_SCALE);
        for(let i=0;i<6;i++)part(filter,'stone',i%2?0xc7bba0:0xa8a28c,(i%3-1)*.11,
          .06+Math.floor(i/3)*.04,.04-Math.floor(i/3)*.08,.083,.061,.074);
        details.filter=filter;details.baked=[bakeChildren(filter)];
      }else{
        // The entire building gives way to a low pile of timbers at the end of service.
        const debris=new T.Group();visual.add(debris);
        for(let i=0;i<6;i++) part(debris,'cube',i%2?PALETTE.bark:PALETTE.sand,(rand()-.5)*1.9,.13+rand()*.16,(rand()-.5)*1.5,.28,.27,.8).rotation.y=rand()*3;
        details.debris=debris;details.baked=[bakeChildren(debris)];
      }
    } else if(p.kind==='tree') details=tree(visual,rand);
    else if(p.kind==='grazer') details=grazer(visual);
    else for(let i=0;i<7;i++){
      const a=i*2.4,r=i===0?0:.56;
      const crystal=part(visual,'stone',i%2?0x839f9d:0x9fb6ab,Math.cos(a)*r,.29,Math.sin(a)*r,.4,.45+rand()*.42,.34);
      crystal.rotation.set(rand()*.4,a,rand()*.4);
    }
    if(p.kind==='ore')details.baked=[bakeChildren(visual)];
    visual.rotation.y=templates[p.kind]?0:rand()*Math.PI*2;
    return {root,visual,sample:{x:p.x,z:p.z},...details};
  }
  function removeVisual(map,id,v){
    scene.remove(v.root);v.shell?.material.dispose();v.channels?.material.dispose();
    v.cloud?.material.dispose();v.leafMaterial?.dispose();v.baked?.forEach(g=>g?.dispose());map.delete(id);
  }
  function reconcile(map,list,create,update){
    const ids=new Set();
    for(const entry of list){
      ids.add(entry.id);let v=map.get(entry.id);
      if(!v){v=create(entry);map.set(entry.id,v);}
      update(v,entry);
    }
    for(const [id,v] of map)if(!ids.has(id))removeVisual(map,id,v);
  }
  const ghosts=[], ghostMat=new T.MeshStandardMaterial({color:0x49655b,emissive:0x355449,transparent:true,opacity:.48});
  function shapeGhost(slot,footprint){
    if(!footprint){slot.mesh.geometry=geo.cube;return;}
    const {cols,lines}=footprint,rows=lines.length;
    const signature=cols+'/'+lines.join(',');
    if(slot.signature===signature){slot.mesh.geometry=slot.surface;return;}
    // Emit a continuous roof and only exposed edges, including the walls of
    // openings. Adjacent occupied cells must not have internal translucent faces.
    const vertices=[],normals=[];
    const occupied=(x,z)=>x>=0&&x<cols&&z>=0&&z<rows&&(lines[z]&(1<<x))!==0;
    const top=.5,bottom=-.5;
    function quad(a,b,c,d,n){
      vertices.push(...a,...b,...c,...a,...c,...d);
      for(let i=0;i<6;i++)normals.push(...n);
    }
    for(let z=0;z<rows;z++){
      const near=z/rows-.5,far=(z+1)/rows-.5;
      for(let x=0;x<cols;x++){
        if(!occupied(x,z))continue;
        const left=x/cols-.5,right=(x+1)/cols-.5;
        if(!occupied(x-1,z)){
          let end=x+1;while(occupied(end,z))end++;
          const edge=end/cols-.5;
          quad([left,top,near],[left,top,far],[edge,top,far],[edge,top,near],[0,1,0]);
          quad([left,bottom,near],[left,bottom,far],[left,top,far],[left,top,near],[-1,0,0]);
        }
        if(!occupied(x+1,z))quad([right,bottom,far],[right,bottom,near],[right,top,near],[right,top,far],[1,0,0]);
        if(!occupied(x,z-1))quad([right,bottom,near],[left,bottom,near],[left,top,near],[right,top,near],[0,0,-1]);
        if(!occupied(x,z+1))quad([left,bottom,far],[right,bottom,far],[right,top,far],[left,top,far],[0,0,1]);
      }
    }
    const count=vertices.length/3;
    // Video frames reuse a fixed slot. Only grow buffers at capacity boundaries
    // and explicitly free the replaced GPU buffers.
    if(!slot.surface||slot.surface.getAttribute('position').count<count){
      slot.surface?.dispose();
      slot.surface=new T.BufferGeometry();
      const capacity=T.MathUtils.ceilPowerOfTwo(Math.max(count,6));
      for(const key of ['position','normal']){
        const attribute=new T.BufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage);
        slot.surface.setAttribute(key,attribute);
      }
      slot.surface.boundingSphere=new T.Sphere(new T.Vector3(),Math.sqrt(3)/2);
    }
    const position=slot.surface.getAttribute('position'),normal=slot.surface.getAttribute('normal');
    position.array.set(vertices);normal.array.set(normals);
    position.needsUpdate=true;normal.needsUpdate=true;
    slot.surface.setDrawRange(0,count);
    slot.signature=signature;slot.mesh.geometry=slot.surface;
  }
  let settlement=null,lastActionTime=0;
  function sync(state,sensors,boxes,clock,dt,rate=PACE.slow){
    const actionTime=state.actionElapsed;
    if(settlement!==state){
      for(const map of [props,actors])for(const [id,v] of map)removeVisual(map,id,v);
      settlement=state;orbWalking=0;orbGait=0;orbBreath=0;orb.rotation.y=state.ball.heading||0;
      orb.position.set(state.ball.x,0,state.ball.z);
      lastActionTime=actionTime;
    }
    // The clock has already integrated the speed curve. Using its elapsed
    // action time also works for frames that cross a change of speed.
    const actionDt=Math.max(0,Math.min(actionTime-lastActionTime,dt*PACE.fast));
    lastActionTime=actionTime;
    const cover=T.MathUtils.smoothstep(rate,PACE.slow,PACE.fast);
    if(cover!==cloudCover){
      cloudCover=cover;contactShading.opacity=shadowMat.opacity*(1-cover);
      for(const material of residentShading.values())material.opacity=1-cover;
    }
    updateCommons(state,actionTime,clock,cloudCover);
    const energy=state.energy;
    updateField(state);
    const solarAngle=worldTime(state.elapsed).dayFraction*TAU;
    const daylight=T.MathUtils.smoothstep(-Math.cos(solarAngle),-.36,.40);
    sun.position.set(-22*Math.sin(solarAngle),12+15*daylight,-11);
    sun.color.setHSL(.10-.025*energy.demand,.33-.16*energy.demand,.87);
    sun.intensity=.52+(1.58-.51*energy.demand)*daylight;
    hemi.intensity=1.18+.72*daylight+.16*energy.demand;
    scene.background.copy(SKY.autumn).lerp(SKY.winter,energy.demand).lerp(SKY.night,.83*(1-daylight));
    scene.fog.color.copy(scene.background);
    const sound=sensors?.audio;
    const bass=sound?.active?sound.low:0, high=sound?.active?sound.high:0;
    reconcile(props,state.entities,spawnEntity,(v,e)=>{
      const point=e.kind==='grazer'?groundSample(v.sample,e,state):e;
      v.root.position.set(point.x,0,point.z);
      const sprout=e.kind!=='monolith'&&e.age<1.4?Math.min(1,.18+e.age/1.4):1;
      v.visual.scale.setScalar(sprout);
      const planted=v.leaves||e.kind==='garden';
      const residue=planted?energy.pollution*T.MathUtils.lerp(BACKGROUND_FALLOUT,1,beaconExposure(state,e)):0;
      if(e.kind==='ore')v.visual.scale.y*=.48+.52*e.stock/e.capacity;
      if(v.channels){
        v.channels.material.emissiveIntensity=energy.running?.64+.10*Math.sin(clock*2.5):.015;
        v.channels.material.color.setScalar(energy.running?1:.36+.26*energy.warmth);
        const filter=e.filter??0;
        v.filter.visible=filter>.001;v.filter.scale.y=.22+.78*filter;
      }else if(v.shell){
        const age=e.life>0?T.MathUtils.clamp(e.age/e.life,0,1):0;
        v.shell.visible=age<1;v.debris.visible=age>=1;
        v.shell.material.color.setRGB(1-age*.20-residue*.14,1-age*.27-residue*.26,1-age*.33-residue*.31);
      }
      if(v.leaves){
        v.leafMaterial.color.setRGB(1-residue*.26,1-residue*.64,1-residue*.57);
        v.leaves.rotation.z=.016*Math.sin(clock*1.55+e.x)+bass*.035;
        v.fruit.visible=e.stock>=1;
        v.fruit.scale.setScalar(.65+.35*T.MathUtils.clamp(e.stock/Math.max(1,e.capacity),0,1));
      }
      if(e.kind==='grazer'){
        v.visual.rotation.y+=angleDelta(v.visual.rotation.y,point.heading||0)*ease(MOTION.turnRate,actionDt);
        v.body.position.y=.034*Math.abs(Math.sin(actionTime*5.2+e.z));
      }
    });
    reconcile(actors,state.residents,spawnResident,(v,p)=>{
      residentPose(v,p,state,sound,actionTime,actionDt);
      const weakness=p.ailing?1-.35*clamp01(p.health??1):0;
      v.cloud.scale.y=RESIDENT_RADIUS*3.25*(1-.30*weakness);
      v.cloud.position.y=RESIDENT_RADIUS*1.07*(1-.35*weakness);
      updateMist(v.cloud,v.body,v.contact,clock,v.phase);
    });
    const b=state.ball;
    groundSample(orbGround,b,state);
    const orbDistance=Math.hypot(orbGround.x-orb.position.x,orbGround.z-orb.position.z);
    const moved=orbDistance<MOTION.snapLimit*actionDt?orbDistance:0;
    orbGait+=moved*TAU/(BODY_RADIUS.ball*5.2);
    orbWalking+=(clamp01(moved/Math.max(.0001,actionDt*2.3))-orbWalking)*ease(6,actionDt);
    orbBreath=(orbBreath+actionDt*(1.7+.7*(1-b.mood)))%TAU;
    orb.position.set(orbGround.x,floorHeight(orbGround,state.entities),orbGround.z);
    const action=b.lastAction,actionPhase=action&&!state.ended?clamp01((actionTime-action.time)/.62):1;
    const reach=Math.sin(Math.PI*actionPhase)**2;
    let facing=orbGround.heading||0;
    if(action&&reach>.01){
      const toward=Math.atan2(action.x-b.x,action.z-b.z);
      facing+=angleDelta(facing,toward)*reach*(1-orbWalking);
    }
    orb.rotation.y+=angleDelta(orb.rotation.y,facing)*ease(7,actionDt);
    const touchAge=b.touchedAt===undefined||state.ended?Infinity:Math.max(0,actionTime-b.touchedAt);
    const vitality=clamp01(((b.energy+b.mood)/2-.22)/.63);
    const touch=touchAge<1.2?gesture(touchAge,0,1.2):0;
    const rebound=-.11*(1-.40*vitality)*gesture(touchAge,0,1.05-.65*vitality)
      +.08*vitality*gesture(touchAge,.20,1.08);
    const pulse=.025*Math.sin(orbBreath)+bass*.045+Math.sin(orbGait)*orbWalking*.055+rebound;
    const orbScale=BODY_RADIUS.ball/MOTION.rigRadius;
    ball.body.scale.set(orbScale/Math.sqrt(1+pulse),orbScale*(1+pulse),orbScale/Math.sqrt(1+pulse));
    ball.body.position.y=BODY_RADIUS.ball*(1+pulse+.12*Math.max(0,Math.sin(orbGait))*orbWalking+high*.07
      +.13*vitality*gesture(touchAge,.20,1.08));
    ball.body.rotation.x=.15*reach-(b.cargo ? .045*orbWalking : 0);
    carryCargo(b,state,action,actionPhase);
    updateMist(orbMist,ball.body,orbContact,clock,1.4);
    ball.skin.material.color.setHSL(.075+.24*b.mood,.40,.72+.12*(b.energy??.7));
    ball.skin.material.emissiveIntensity=(b.possessed>0?.57:.16)+touch*.35;
    boxes.forEach((box,i)=>{
      if(!ghosts[i]){const mesh=new T.Mesh(geo.cube,ghostMat);mesh.name='桌面实时剪影';ghosts[i]={mesh};scene.add(mesh);}
      shapeGhost(ghosts[i],box.footprint);
      const silhouette=ghosts[i].mesh;silhouette.visible=true;silhouette.position.set(box.x,.32,box.z);
      silhouette.scale.set(box.width,.58,box.depth);
    });
    for(let i=boxes.length;i<ghosts.length;i++)ghosts[i].mesh.visible=false;
  }
  return {scene,orb,sync,overviewHeight,get cloudCover(){return cloudCover;}};
}

