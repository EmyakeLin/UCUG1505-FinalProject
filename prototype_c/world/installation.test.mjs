import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {UNIT_QUAD,solveHomography} from './homography.mjs';

// The offline builder resolves bare module names with an import map.
const source = (await readFile(new URL('installation.js',import.meta.url),'utf8'))
  .replace("from 'homography'", "from '" + new URL('homography.mjs',import.meta.url).href + "'");
const {measureDesk,perimeterProjection,occupiedPerimeter,createPresenceTracker,createDeskTracker,createSensors} =
  await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));

function deskFrame(rectangles) {
  const count = 96*72, foreground = new Uint8Array(count), rgb = new Uint8Array(count*3);
  for (const [x,y,w,h,color] of rectangles) for (let dy=0;dy<h;dy++) for (let dx=0;dx<w;dx++) {
    const i=x+dx+96*(y+dy);foreground[i]=1;rgb.set(color||[94,140,75],i*3);
  }
  return measureDesk(foreground,rgb,new Int32Array(count),new Uint8Array(count));
}
test('a central object and an arriving arm have different effects even in the same camera frame', () => {
  const square = [44,33,9,9],arm = [0,12,22,9];
  assert.equal(deskFrame([square]).occupiedEdge,false);
  assert.equal(deskFrame([[20,20,37,32]]).occupiedEdge,false);
  const both = deskFrame([square,arm]);
  assert.equal(both.occupiedEdge,true);
  assert.equal(both.objects.length,1);
  assert.equal(both.objects[0].shape,'block');
  assert.equal(deskFrame([arm]).objects.length,0);
  assert.equal(deskFrame([[0,0,96,72]]).occupiedEdge,false);
});

test('visible space beyond the calibrated desk admits a nearby visitor without declaring a table gift', () => {
  const quad=UNIT_QUAD.map(p=>({x:.14+.72*p.x,y:.14+.72*p.y}));
  const width=320,height=180,offsets=perimeterProjection(solveHomography(UNIT_QUAD,quad),width,height);
  const blank=new Uint8ClampedArray(width*height*4),scene=blank.slice();
  // Five adjacent intervals just past the top edge, at both sampling depths.
  for(const offset of offsets.slice(12,22))scene.fill(190,offset,offset+3);
  assert.equal(occupiedPerimeter(scene,blank,offsets),true);
  scene.fill(160);
  assert.equal(occupiedPerimeter(scene,blank,offsets),false);
  const tight=perimeterProjection(solveHomography(UNIT_QUAD,UNIT_QUAD),width,height);
  assert.equal(occupiedPerimeter(scene,blank,tight),false);
});

test('presence edges are debounced, stalls do not count as evidence, and disconnect reports departure once', () => {
  const changes=[],tracker=createPresenceTracker(v=>changes.push(v));
  tracker.update(true,0);tracker.update(true,1000);
  assert.equal(tracker.present,false);
  tracker.update(true,1110);tracker.update(true,1220);assert.deepEqual(changes,[true]);
  tracker.update(false,1330);tracker.update(true,1440);
  for(let t=1550;t<=2980;t+=110)tracker.update(false,t);
  assert.equal(tracker.present,true);
  tracker.update(false,3090);assert.deepEqual(changes,[true,false]);
  tracker.update(true,3200);tracker.update(true,3310);tracker.update(true,3420);
  tracker.clear();tracker.clear();assert.deepEqual(changes,[true,false,true,false]);
});

test('a tabletop gesture is immediate, a gift takes three seconds, and a moved settled object stays one gift', () => {
  const signals=[],gifts=[],blocks=[];
  const tracker=createDeskTracker(g=>{gifts.push(g);return {ok:true};},b=>blocks.push(b),o=>signals.push(o.x));
  function at(t,x=44,extra=[]) {tracker.update(deskFrame([[x,33,9,9],...extra]).objects,t);}
  at(0);assert.equal(signals.length,1);assert.equal(gifts.length,0);assert.equal(blocks.at(-1).length,1);
  for(let t=100;t<3000;t+=100)at(t,t%200===0?44:45);
  assert.equal(signals.length,1);assert.equal(gifts.length,0);
  at(3000);assert.equal(gifts.length,1);assert.equal(blocks.at(-1).length,0);
  for(let t=3100;t<=4000;t+=100)at(t,63);
  assert.equal(signals.length,2);assert.equal(gifts.length,1);
  for(let t=4100;t<=8000;t+=100)at(t,63,[[24,21,6,6,[210,70,50]]]);
  assert.equal(signals.length,3);assert.equal(gifts.length,2);
});

test('video suspension cannot turn an unchanged object into a new gesture or elapsed unseen dwell time', () => {
  let signals=0,gifts=0;
  const tracker=createDeskTracker(()=>{gifts++;},()=>{},()=>{signals++;});
  const objects=()=>deskFrame([[44,33,8,6]]).objects;
  for(let t=0;t<=2100;t+=100)tracker.update(objects(),t);
  tracker.interrupt();
  for(let t=9000;t<=11900;t+=100)tracker.update(objects(),t);
  assert.equal(signals,1);assert.equal(gifts,0);
  tracker.update(objects(),12000);
  tracker.update(objects(),18000);
  for(let t=18100;t<=19400;t+=100)tracker.update([],t);
  tracker.update(objects(),19500);
  assert.equal(signals,1);assert.equal(gifts,1);
  for(let t=19600;t<=21700;t+=100)tracker.update([],t);
  tracker.update(objects(),21800);assert.equal(signals,2);
});

function syntheticCamera(t, quad = UNIT_QUAD) {
  const store=new Map(quad ? [['ucug1505-prototype-c-desk-v2-device',JSON.stringify(quad)]] : []);
  let now=0,scene=()=>null,sampleVideo;
  const noop=()=>{};
  const context={clearRect:noop,drawImage:noop,beginPath:noop,arc:noop,fill:noop,moveTo:noop,lineTo:noop,
    closePath:noop,stroke:noop,getImageData(_x,_y,width,height){
      const data=new Uint8ClampedArray(width*height*4);
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const color=scene(x,y);if(color)data.set(color,(x+y*width)*4);}
      return {data};
    }};
  const canvas={getContext:()=>context,setAttribute:noop,addEventListener:noop,removeEventListener:noop};
  const video={videoWidth:96,videoHeight:72,readyState:2,currentTime:0,play:async()=>{}};
  const track={stop:noop,addEventListener:noop};
  const stream={getVideoTracks:()=>[track],getTracks:()=>[track]};
  function substitute(key,value){
    const prior=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
    t.after(()=>{if(prior)Object.defineProperty(globalThis,key,prior);else delete globalThis[key];});
  }
  substitute('document',{createElement:type=>type==='canvas'?canvas:video});
  substitute('navigator',{mediaDevices:{getUserMedia:async()=>stream}});
  substitute('localStorage',{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)});
  substitute('performance',{now:()=>now});
  substitute('setInterval',fn=>{sampleVideo=fn;return 1;});substitute('clearInterval',noop);
  return {setScene:fn=>{scene=fn;}, frames(n){for(let i=0;i<n;i++){now+=110;video.currentTime=now/1000;sampleVideo();}},
    stall(ms){now+=ms;sampleVideo();},
    resize(w,h){video.videoWidth=w;video.videoHeight=h;},
    sensors(){
      const signal=[],presence=[],drops=[],changes=[];
      const sensor=createSensors({onDrop:e=>drops.push(e),onObjectPlaced:e=>signal.push(e),
        onSceneChange:()=>changes.push(now),onPresence:v=>presence.push(v),onSilhouettes:noop,onSound:noop});
      return {sensor,signal,presence,drops,changes};
    }};
}

test('a broad hand motion slows the world on the first changed frame, even without a tracked gift', async t => {
  const rig=syntheticCamera(t),{sensor,changes,presence,drops}=rig.sensors();
  const arm=top=>(x,y)=>x<25&&y>=top&&y<top+12 ? [170,90,45] : null;
  try {
    assert.ok(await sensor.camera());assert.ok(sensor.background());
    rig.frames(1);
    rig.setScene(arm(14));rig.frames(1);
    assert.deepEqual(changes,[220]);
    assert.deepEqual(presence,[]);
    assert.deepEqual(sensor.sample().vision.objects,[]);
    rig.setScene(arm(38));rig.frames(1);
    assert.deepEqual(changes,[220,330]);
    rig.frames(30);
    assert.deepEqual(changes,[220,330]);
    assert.deepEqual(drops,[]);
    rig.setScene(()=>null);rig.frames(1);
    assert.deepEqual(changes,[220,330,3740]);
  } finally {sensor.dispose();}
});

test('a small object can settle into a gift without crossing the rapid slowdown threshold', async t => {
  const rig=syntheticCamera(t),{sensor,changes,drops}=rig.sensors();
  try {
    assert.ok(await sensor.camera());assert.ok(sensor.background());rig.frames(1);
    rig.setScene((x,y)=>x>=40&&x<47&&y>=32&&y<39 ? [200,110,50] : null);
    rig.frames(28);assert.equal(sensor.sample().vision.objects.length,1);
    assert.deepEqual(drops,[]);assert.deepEqual(changes,[]);
    rig.frames(1);assert.equal(drops.length,1);
    rig.setScene(()=>null);rig.frames(1);assert.deepEqual(changes,[]);
  } finally {sensor.dispose();}
});

test('the scene threshold uses both changed area and RGB contrast between consecutive frames', async t => {
  const rig=syntheticCamera(t,null),{sensor,changes}=rig.sensors();
  const paint=(count,rgb)=>(x,y)=>x+y*96<count ? rgb : null;
  try {
    assert.ok(await sensor.camera());
    // Three percent of a 96×72 frame requires 208 visibly changed pixels.
    rig.setScene(paint(207,[81,0,0]));rig.frames(1);assert.equal(changes.length,0);
    rig.setScene(()=>null);rig.frames(1);assert.equal(changes.length,0);
    rig.setScene(paint(208,[26,27,27]));rig.frames(1);assert.equal(changes.length,0);
    rig.setScene(()=>null);rig.frames(1);assert.equal(changes.length,0);
    rig.setScene(paint(96*72,[26,27,27]));rig.frames(1);assert.equal(changes.length,0);
    rig.setScene(()=>null);rig.frames(1);assert.equal(changes.length,0);
    rig.setScene(paint(208,[27,27,27]));rig.frames(1);assert.equal(changes.length,1);
  } finally {sensor.dispose();}
});

test('raw camera motion works before setup and starts with a fresh frame after gaps, resizing or reconnecting', async t => {
  const rig=syntheticCamera(t,null),{sensor,changes}=rig.sensors();
  const band=(x,y)=>x<12&&y<36 ? [50,160,210] : null;
  try {
    rig.setScene(band);assert.ok(await sensor.camera());assert.deepEqual(changes,[]);
    assert.equal(sensor.sample().vision.calibrated,false);assert.equal(sensor.sample().vision.ready,false);
    rig.setScene(()=>null);rig.frames(1);assert.equal(changes.length,1);
    rig.setScene(band);rig.stall(2100);rig.frames(1);assert.equal(changes.length,1);
    rig.setScene(()=>null);rig.frames(1);assert.equal(changes.length,2);
    rig.resize(100,76);rig.setScene(band);rig.frames(1);assert.equal(changes.length,2);
    rig.setScene(()=>null);rig.frames(1);assert.equal(changes.length,3);
    await sensor.camera('off');rig.setScene(band);assert.ok(await sensor.camera());
    assert.equal(changes.length,3);
  } finally {sensor.dispose();}
});

test('visible motion outside the calibrated tabletop still counts against the entire camera image', async t => {
  const inner=UNIT_QUAD.map(p=>({x:.2+.6*p.x,y:.2+.6*p.y}));
  const rig=syntheticCamera(t,inner),{sensor,changes}=rig.sensors();
  try {
    assert.ok(await sensor.camera());assert.ok(sensor.background());rig.frames(1);
    rig.setScene((x,y)=>x<12&&y<36 ? [180,100,45] : null);
    rig.frames(1);
    assert.equal(changes.length,1);assert.deepEqual(sensor.sample().vision.objects,[]);
  } finally {sensor.dispose();}
});

test('calibrated camera frames drive real sensor callbacks before dwell and on disconnect', async t => {
  const rig=syntheticCamera(t), {sensor,signal,presence,drops}=rig.sensors();
  try {
    assert.ok(await sensor.camera('device'));assert.ok(sensor.background());
    rig.setScene((x,y)=>(x<22&&y>=12&&y<21 || x>=44&&x<53&&y>=33&&y<42)?[180,80,40]:null);
    rig.frames(28);assert.equal(signal.length,1);assert.equal(drops.length,0);
    assert.deepEqual(presence,[true]);assert.equal(sensor.sample().vision.present,true);
    rig.frames(1);assert.equal(drops.length,1);
    assert.equal(drops[0].shape,'block');assert.equal(drops[0].x,signal[0].x);
    await sensor.camera('off');assert.deepEqual(presence,[true,false]);assert.equal(sensor.sample().vision.present,false);
  } finally {sensor.dispose();}
});

test('the enrolled token alone is a monolith across position, rotation, size, brightness and reopening', async t => {
  const rig=syntheticCamera(t), blank=()=>null;
  const amber=[185,91,32], darker=[140,68,29];
  function token(cx,cy,angle,scale,color) {
    return (x,y)=>{
      const dx=(x-cx)/scale,dy=(y-cy)/scale, u=Math.cos(angle)*dx+Math.sin(angle)*dy, v=-Math.sin(angle)*dx+Math.cos(angle)*dy;
      return Math.abs(u)<=4&&Math.abs(v)<=10 && (u<0||v>3)?color:null;
    };
  }
  let {sensor,signal,drops}=rig.sensors();
  try {
    assert.equal(sensor.registerMonolith(),false);assert.equal(sensor.monolithStatus(),'none');
    assert.ok(await sensor.camera('device'));assert.ok(sensor.background());
    assert.ok(sensor.registerMonolith());assert.equal(sensor.monolithStatus(),'sampling');
    const sample=token(32,29,0,1,amber);
    rig.setScene((x,y)=>sample(x,y)||(x>62&&x<70&&y>38&&y<48?amber:null));
    rig.frames(10);assert.equal(sensor.hasMonolith(),false);
    rig.setScene(sample);rig.frames(35);
    assert.equal(sensor.monolithStatus(),'removing');assert.deepEqual(drops,[]);assert.deepEqual(signal,[]);
    rig.setScene(blank);rig.frames(7);assert.equal(sensor.monolithStatus(),'ready');
    rig.setScene(token(62,31,Math.PI/3,1.3,darker));
    rig.frames(28);assert.deepEqual(drops,[]);assert.equal(signal.length,1);
    rig.frames(20);assert.deepEqual(drops.map(d=>d.shape),['monolith']);
    rig.setScene(blank);rig.frames(20);assert.equal(sensor.sample().vision.objects.length,0);
    sensor.dispose();
    ({sensor,signal,drops}=rig.sensors());
    assert.equal(sensor.hasMonolith(),true);assert.ok(await sensor.camera('device'));assert.ok(sensor.background());
    for(const angle of [5,25,45,65,90,125,175]) {
      rig.setScene(token(45.3,36.7,angle*Math.PI/180,.85,darker));rig.frames(1);
      assert.equal(sensor.sample().vision.objects[0].shape,'monolith','rotated '+angle+' degrees');
    }
    rig.setScene(blank);rig.frames(20);
    const rotated=token(44,38,Math.PI/2,1,amber), blue=token(69,48,0,1,[35,90,200]);
    rig.setScene((x,y)=>rotated(x,y)||blue(x,y)||(Math.hypot(x-20,y-20)<6?amber:null));
    rig.frames(33);assert.deepEqual(drops.sort((a,b)=>a.x-b.x).map(d=>d.shape),['block','monolith','long']);
    assert.equal(sensor.clearMonolith(),true);assert.equal(sensor.monolithStatus(),'none');
    rig.setScene(blank);rig.frames(20);rig.setScene(rotated);rig.frames(33);
    assert.equal(drops.at(-1).shape,'long');
  } finally {sensor.dispose();}
});

test('a rotated oval of the same colour stays distinct from a registered square', async t => {
  const rig=syntheticCamera(t),{sensor}=rig.sensors(),green=[46,155,89];
  const silhouette=(square,angle)=>(x,y)=>{
    const dx=x-47.3,dy=y-34.7;
    const u=dx*Math.cos(angle)+dy*Math.sin(angle),v=dy*Math.cos(angle)-dx*Math.sin(angle);
    return (square?Math.abs(u)<8&&Math.abs(v)<8:Math.hypot(u/8,v/6)<1)?green:null;
  };
  try {
    assert.ok(await sensor.camera());sensor.background();sensor.registerMonolith();
    rig.setScene(silhouette(true,0));rig.frames(8);
    rig.setScene(()=>null);rig.frames(7);assert.equal(sensor.monolithStatus(),'ready');
    for(let deg=0;deg<180;deg+=15) {
      rig.setScene(silhouette(false,deg*Math.PI/180));rig.frames(1);
      assert.notEqual(sensor.sample().vision.objects[0].shape,'monolith');
    }
    rig.setScene(silhouette(true,Math.PI/4));rig.frames(1);
    assert.equal(sensor.sample().vision.objects[0].shape,'monolith');
  } finally {sensor.dispose();}
});
