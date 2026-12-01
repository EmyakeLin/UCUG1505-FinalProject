import test from 'node:test';
import assert from 'node:assert/strict';
import {createExhibitClock, PACE, STORY_MINUTES_PER_SECOND} from './exhibit-clock.mjs';
import {createColony, ROUND_SECONDS, TECH, CHAPTERS, KINDS, BODY_RADIUS, MODEL_SCALE, RESIDENT_RADIUS, furniturePassage, cropRegrowthFactor, siteExposure} from './colony.mjs';

function haulingScene() {
  const game = createColony({seed: 8});
  Object.assign(game.state.residents[0], {x: 15, z: 10, heading: 0, cargo: {kind: 'wood', amount: 2}});
  Object.assign(game.state.ball, {x: -15, z: 10, heading: 0, cargo: {kind: 'stone', amount: 2}});
  return game;
}

function sameActions(actual, expected) {
  for (const [a, b] of [[actual.ball, expected.ball], ...actual.residents.map((r, i) => [r, expected.residents[i]])]) {
    for (const key of ['x', 'z', 'heading']) assert.ok(Math.abs(a[key] - b[key]) < 1e-6, key);
    assert.deepEqual(a.cargo, b.cargo);
    assert.equal(a.activity, b.activity);
    assert.equal(a.job?.siteId, b.job?.siteId);
    assert.ok(Math.abs((a.job?.remaining ?? 0) - (b.job?.remaining ?? 0)) < 1e-6);
  }
}

test('a walking resident and an autonomous world ball carry their parcels at the exhibit pace', () => {
  const reference = haulingScene(), slowClock = createExhibitClock();
  slowClock.setManual(true, PACE.slow);
  reference.step(slowClock.advance(6), 6);
  for (const pace of [PACE.present, PACE.fast]) {
    const game = haulingScene(), clock = createExhibitClock(), realSeconds = 6 / pace;
    clock.setManual(true, pace);
    game.step(clock.advance(realSeconds), realSeconds);
    sameActions(game.state, reference.state);
  }
  const carrier = reference.state.residents[0], ball = reference.state.ball;
  assert.ok(Math.hypot(carrier.x - 15, carrier.z - 10) > 5 && Math.abs(carrier.heading) > .2);
  assert.ok(Math.hypot(ball.x + 15, ball.z - 10) > 4);
  assert.equal(carrier.cargo?.kind, 'wood');
  assert.equal(ball.cargo?.kind, 'stone');
});

test('interrupting the approach and idle ramps preserves distance, work progress and deliveries', () => {
  const game = haulingScene(), reference = haulingScene();
  const clock = createExhibitClock(), slowClock = createExhibitClock();
  slowClock.setManual(true, PACE.slow);
  function advance(seconds) {
    const calendar = clock.advance(seconds), slowSeconds = calendar * STORY_MINUTES_PER_SECOND;
    game.step(calendar, seconds);
    reference.step(slowClock.advance(slowSeconds), slowSeconds);
    sameActions(game.state, reference.state);
  }
  clock.presence(true);
  advance(.1);
  clock.interact();
  advance(.5);
  advance(.5);
  advance(19);
  advance(4);
  assert.ok(clock.state.rate > PACE.slow && clock.state.rate < PACE.present);
  clock.interact();
  advance(1);
  assert.equal(clock.state.rate, PACE.slow);
  assert.ok(game.state.stats.harvested >= 4);
  assert.equal(game.state.ball.cargo, null);
});

test('in close view the world ball walks in real time and the visitor releases it at 35 real seconds',()=>{
  const game=createColony({seed:4}),clock=createExhibitClock();
  clock.setManual(true,PACE.slow);
  const advance=seconds=>game.step(clock.advance(seconds),seconds);
  const ball=game.state.ball,startX=ball.x;
  assert.ok(game.command({type:'possess'}).ok);
  game.command({type:'move',dx:1});advance(1);
  assert.ok(ball.x-startX>2);
  assert.equal(game.state.elapsed*STORY_MINUTES_PER_SECOND,1);
  game.command({type:'move',dx:0,dz:0});
  advance(33.95);assert.ok(ball.possessed>0);
  advance(.05);assert.equal(ball.possessed,0);
  assert.equal(game.state.elapsed*STORY_MINUTES_PER_SECOND,35);
  assert.equal(game.command({type:'move',dx:1}).ok,false);
});

test('a possessed visitor can walk to a tree, pick a real parcel, and deliver it to common storage',()=>{
  const game=createColony({seed:19}),{state,command,step,ballInteractions}=game;
  const tree=state.entities.find(e=>e.kind==='tree'&&e.x===11);
  const pick={type:'interact',kind:'gatherWood',targetId:tree.id};
  assert.equal(command(pick).ok,false);
  command({type:'possess'});
  assert.equal(command(pick).ok,false);
  command({type:'move',dx:1});step(4);
  command({type:'move',dz:1});step(.5);
  command({type:'move',dx:0,dz:0});
  assert.deepEqual(ballInteractions().filter(c=>c.targetId===tree.id).map(c=>c.kind),['gatherWood','gatherFood']);
  const onTree=tree.stock,inStore=state.resources.wood;
  assert.ok(command(pick).ok);
  assert.deepEqual(state.ball.cargo,{kind:'wood',amount:2});
  assert.equal(tree.stock,onTree-2);assert.equal(state.resources.wood,inStore);
  assert.equal(command(pick).ok,false);
  const unload={type:'interact',kind:'unload',targetId:'commons'};
  assert.equal(command(unload).ok,false);
  command({type:'move',dx:-1});step(4);
  command({type:'move',dz:-1});step(1);
  command({type:'move',dx:0,dz:0});
  const stock=state.resources.wood,returned=state.stats.harvested;
  assert.equal(ballInteractions()[0].kind,'unload');
  assert.ok(command(unload).ok);assert.equal(state.resources.wood,stock+2);
  assert.equal(state.stats.harvested,returned+2);assert.equal(state.ball.cargo,null);
  assert.equal(command(unload).ok,false);
  assert.deepEqual(state.ball.lastAction,{kind:'unload',targetId:'commons',x:0,z:0,time:state.elapsed,resource:'wood'});
});

test('hand actions respect tabletop barriers and target individual residents',()=>{
  const {state,command,setSilhouettes,ballInteractions}=createColony({seed:9}),r=state.residents[0];
  Object.assign(state.ball,{x:15,z:10});Object.assign(r,{x:15,z:11.2});
  command({type:'possess'});
  const before=state.residents.map(p=>p.mood);
  const encourage={type:'interact',kind:'encourage',targetId:r.id};
  setSilhouettes([{x:15,z:10.6,width:.8,depth:.06}]);
  assert.deepEqual(ballInteractions(),[]);assert.equal(command(encourage).ok,false);
  setSilhouettes([]);assert.ok(command(encourage).ok);assert.ok(r.mood>before[0]);
  assert.ok(r.encouragedUntil>state.elapsed);assert.equal(command(encourage).ok,false);
  assert.deepEqual(state.residents.slice(1).map(p=>p.mood),before.slice(1));
});

test('fruit, garden produce and grazing supplies come from their individual stocks',()=>{
  for(const kind of ['tree','garden','grazer']){
    const {state,command,ballInteractions}=createColony({seed:4});
    const site=state.entities.find(e=>e.kind===kind);
    const near=kind==='garden'?{x:site.x-.22,z:site.z+.7}:{x:site.x,z:site.z+site.radius+1};
    Object.assign(state.ball,near);
    const food={type:'interact',kind:'gatherFood',targetId:site.id};
    command({type:'possess'});site.stock=1;
    assert.ok(ballInteractions().some(c=>c.kind===food.kind&&c.targetId===site.id));
    assert.ok(command(food).ok);assert.equal(site.stock,0);
    assert.deepEqual(state.ball.cargo,{kind:'food',amount:1});
    Object.assign(state.ball,{x:0,z:0});command({type:'interact',kind:'unload',targetId:'commons'});
    Object.assign(state.ball,near);
    assert.equal(command(food).ok,false);assert.equal(state.ball.cargo,null);
  }
});

test('held cargo survives release, possession expiry and restore; the workshop consumes it only once at its bench',()=>{
  const game=createColony({seed:7}),{state,command,step}=game;
  const ore=state.entities.find(e=>e.kind==='ore'),shop=state.entities.find(e=>e.kind==='workshop');
  Object.assign(state.ball,{x:ore.x,z:ore.z-2});ore.stock=1;
  command({type:'possess'});
  assert.ok(command({type:'interact',kind:'gatherStone',targetId:ore.id}).ok);
  assert.equal(ore.stock,0);const cargo={kind:'stone',amount:1};
  command({type:'release'});assert.deepEqual(state.ball.cargo,cargo);
  command({type:'possess'});step(35);assert.equal(state.ball.possessed,0);assert.deepEqual(state.ball.cargo,cargo);
  const resumed=createColony({saved:JSON.parse(JSON.stringify(state))});
  const {ball}=resumed.state;assert.equal(ball.possessed,0);assert.equal(ball.lastAction,null);assert.deepEqual(ball.cargo,cargo);
  const craft={type:'interact',kind:'craft',targetId:shop.id};
  Object.assign(ball,{x:shop.x-.31,z:shop.z+3.5});resumed.command({type:'possess'});
  assert.equal(resumed.command(craft).ok,false);
  resumed.command({type:'move',dz:-1});resumed.step(1.45);
  resumed.command({type:'move',dx:0,dz:0});
  assert.ok(ball.z<shop.z+.5&&ball.z>=shop.z-.5);
  const liveShop=resumed.state.entities.find(e=>e.id===shop.id),age=liveShop.age;
  liveShop.age=liveShop.life;assert.equal(resumed.command(craft).ok,false);assert.deepEqual(ball.cargo,cargo);
  liveShop.age=age;
  const knowledge=resumed.state.resources.knowledge;
  assert.ok(resumed.command(craft).ok);assert.equal(resumed.state.resources.knowledge,knowledge+1);assert.equal(ball.cargo,null);
  assert.equal(ball.lastAction.resource,'stone');assert.equal(resumed.command(craft).ok,false);
  resumed.step(ROUND_SECONDS);assert.deepEqual(resumed.ballInteractions(),[]);assert.equal(resumed.command(craft).ok,false);
  const old=structuredClone(state);delete old.ball.cargo;
  assert.equal(createColony({saved:old}).state.ball.cargo,null);
  old.ball.cargo={kind:'knowledge',amount:9000};
  assert.equal(createColony({saved:old}).state.ball.cargo,null);
});

test('after release the world ball carries the parcel home, and can be possessed again in transit',()=>{
  const {state,command,step}=createColony({seed:19}),b=state.ball;
  const tree=state.entities.find(e=>e.kind==='tree'&&e.x===11);
  Object.assign(b,{x:tree.x,z:tree.z-2});command({type:'possess'});
  command({type:'interact',kind:'gatherWood',targetId:tree.id});command({type:'release'});
  const start=Math.hypot(b.x,b.z);
  step(3);assert.ok(Math.hypot(b.x,b.z)<start-1);assert.deepEqual(b.cargo,{kind:'wood',amount:2});
  const here={x:b.x,z:b.z};
  command({type:'possess'});step(3);
  assert.equal(b.x,here.x);assert.equal(b.z,here.z);assert.equal(b.cargo.amount,2);
  command({type:'release'});
  let delivered=false;
  for(let i=0;i<220&&!delivered;i++){
    const wood=state.resources.wood,total=state.stats.harvested;
    step(.1);
    if(b.cargo)continue;
    assert.ok(Math.hypot(b.x,b.z)<=1.45);
    assert.equal(state.resources.wood,wood+2);assert.equal(state.stats.harvested,total+2);
    assert.equal(b.lastAction.kind,'unload');delivered=true;
  }
  assert.ok(delivered);
});

test('a timed-out visitor keeps its parcel outside a sealed depot and delivers after the obstruction is lifted',()=>{
  const {state,command,step,setSilhouettes}=createColony({seed:12}),b=state.ball;
  const tree=state.entities.find(e=>e.kind==='tree'&&e.x===11);
  Object.assign(b,{x:tree.x,z:tree.z-2});command({type:'possess'});
  command({type:'interact',kind:'gatherFood',targetId:tree.id});
  // The center tile stays open, while a continuous ring makes it inaccessible.
  setSilhouettes([{x:0,z:0,width:3.6,depth:3.6,footprint:{cols:3,lines:[7,5,7]}}]);
  step(35);assert.equal(b.possessed,0);step(25);
  assert.deepEqual(b.cargo,{kind:'food',amount:2});assert.equal(b.lastAction.kind,'gatherFood');
  setSilhouettes([]);step(28);
  assert.equal(b.cargo,null);assert.equal(b.lastAction.kind,'unload');
  assert.equal(b.lastAction.resource,'food');
});

test('the world ball fits a resident-scale passage under direct control',()=>{
  const {state,command,step,setSilhouettes}=createColony({seed:8});
  assert.ok(BODY_RADIUS.ball>=RESIDENT_RADIUS&&BODY_RADIUS.ball<=RESIDENT_RADIUS*1.15);
  Object.assign(state.ball,{x:16,z:4.2});
  setSilhouettes([15.1,16.9].map(x=>({x,z:9,width:1,depth:6})));
  command({type:'possess'});command({type:'move',dx:0,dz:1});
  step(2);
  assert.equal(state.ball.x,16);assert.ok(state.ball.z>8);
  const z=state.ball.z;
  command({type:'move',dx:0,dz:0});step(.2);
  assert.equal(state.ball.z,z);
});

test('residents ease up to their own pace and slow at the doorstep even near a deadline',()=>{
  function approach(late,loaded){
    const {state,step}=createColony({seed:8}),r=state.residents[0];
    const home=state.entities.find(e=>e.kind==='home');
    r.satiety=1;r.energy=.2;
    if(late){state.elapsed=55;state.goal.warned=true;}
    if(loaded){
      Object.assign(r,{x:6,z:4,heading:Math.atan2(-6,-4),cargo:{kind:'wood',amount:2}});
    }else{
      Object.assign(r,{x:home.x+5,z:home.z+KINDS.home.depth/2+.64,heading:-Math.PI/2});
    }
    const speeds=[];
    for(let i=0;i<45;i++){
      const x=r.x,z=r.z;step(.1);
      speeds.push(Math.hypot(r.x-x,r.z-z)/.1);
      if(!loaded&&r.job?.via?.length===1)break;
    }
    return speeds;
  }
  const walk=approach(false,false),loaded=approach(false,true);
  assert.deepEqual(approach(true,false),walk);
  for(const speeds of [walk,loaded]){
    assert.ok(speeds[0]>.05&&speeds[0]<.5);
    assert.ok(speeds[0]<speeds[1]&&speeds[1]<speeds[2]);
  }
  assert.ok(Math.max(...loaded)<Math.max(...walk));
  assert.ok(walk.at(-1)<walk.at(-2)&&walk.at(-2)<walk.at(-3));
  assert.ok(walk.at(-1)<.3);
});

test('removing a tabletop silhouette restores passage while its settled gift stays in the town', () => {
  const island=createColony({seed:44});
  const {state,command,step,setSilhouettes}=island;
  const barrier={x:0,z:4,width:8,depth:1};
  setSilhouettes([barrier]);
  command({type:'possess'});
  command({type:'move',dx:0,dz:1,heading:0});
  step(1);
  assert.ok(state.ball.z<barrier.z-barrier.depth/2);
  setSilhouettes([]);
  step(1);
  assert.ok(state.ball.z>barrier.z+barrier.depth/2);
  const drop={type:'drop',shape:'round',x:14,z:12};
  setSilhouettes([{...drop,width:3,depth:3}]);
  assert.equal(command(drop).ok,false);
  setSilhouettes([]);
  const placed=command(drop);
  assert.equal(placed.ok,true);
  setSilhouettes([]);
  step(2);
  assert.ok(state.entities.some(site=>site.id===placed.id));
  assert.equal(command(drop).ok,false);
  command({type:'release'});
  assert.equal(command({type:'move',dx:1,dz:0}).ok,false);
});

test('drop shape, color and land together permit homes, food, stone, and living animals',()=>{
  const kinds=new Set();
  for(const shape of ['round','long','block']){
    for(const [x,z] of [[-16,12],[-7,12],[6,12],[15,12],[3,6],[15,-10]]){
      for(const color of ['#88aa77','#e53e31','#2e46d4']){
        const island=createColony({seed:5});
        const result=island.command({type:'drop',shape,color,x,z});
        if(result.ok)kinds.add(result.kind);
      }
    }
  }
  assert.deepEqual([...kinds].sort(),['garden','grazer','home','ore','tree','workshop']);
});

test('residents run a full winter economy and the archive contains four observed periods',()=>{
  const island=createColony({seed:19}),{state,step,command}=island;
  const parcels=new Set();
  for(let t=0;t<ROUND_SECONDS;t++){
    step(1);
    assert.ok(Object.values(state.resources).every(x=>Number.isInteger(x)&&x>=0));
    for(const p of state.residents){
      assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.z)&&p.mood>=0&&p.mood<=1);
      if(p.cargo)parcels.add(p.cargo.kind);
    }
  }
  assert.deepEqual([...parcels].sort(),['food','stone','wood']);
  assert.deepEqual(state.chapters.map(c=>c.id),CHAPTERS.map(c=>c.id));
  assert.equal(state.chapters.reduce((n,c)=>n+c.visits,0),state.energy.visits);
  assert.ok(state.energy.visits>0&&state.stats.built>0&&state.stats.recycled>0);
  assert.equal(state.ended,true);assert.equal(state.elapsed,ROUND_SECONDS);
  const before=JSON.stringify(state);
  assert.equal(command({type:'drop',shape:'round',x:14,z:12}).ok,false);
  assert.equal(command({type:'power',mode:'on'}).ok,false);
  step(10);assert.equal(JSON.stringify(state),before);
  const saved=createColony({saved:state});assert.ok(saved.restored);
  assert.deepEqual(saved.state.ending,state.ending);
});
  
test('research is applied once and technology, objects and town history survive restoring a session',()=>{
  const island=createColony({seed:11});
  const first=TECH.find(t=>t.id==='joinery'),later=TECH.find(t=>t.id==='guild');
  assert.equal(island.command({type:'research',id:later.id}).ok,false);
  const before=island.state.resources.knowledge;
  assert.ok(island.command({type:'research',id:first.id}).ok);
  assert.equal(island.state.resources.knowledge,before-first.cost);
  assert.equal(island.command({type:'research',id:first.id}).ok,false);
  island.command({type:'possess'});island.step(95);
  assert.equal(island.state.ball.possessed,0);
  island.command({type:'possess'});island.command({type:'move',dx:1,dz:1});
  const saved=JSON.parse(JSON.stringify(island.state));
  const restored=createColony({saved});
  assert.equal(restored.state.ball.possessed,0);
  assert.deepEqual(restored.state.resources,saved.resources);
  assert.deepEqual(restored.state.entities,saved.entities);
  assert.deepEqual(restored.state.tech,saved.tech);
  assert.deepEqual(restored.state.events,saved.events);
  assert.equal(restored.command({type:'move',dx:1,dz:1}).ok,false);
  restored.step(200);
  assert.ok(restored.state.stats.repairs>0);
});

test('a site nearer the active source shares more heat but its food grows back more slowly',()=>{
  const g=createColony({seed:23});g.command({type:'power',mode:'on'});g.step(280);
  const st=g.state,beacon=st.entities.find(s=>s.kind==='monolith');
  const near={kind:'tree',x:beacon.x+3,z:beacon.z},far={kind:'tree',x:beacon.x-19,z:beacon.z};
  assert.ok(siteExposure(beacon,near)>siteExposure(beacon,far));
  assert.ok(cropRegrowthFactor(st,near)<cropRegrowthFactor(st,far));
  const measure=point=>{
    const copy=createColony({saved:JSON.parse(JSON.stringify(st))});
    const p=copy.state.residents[0];Object.assign(p,{x:point.x,z:point.z,energy:.60,satiety:.70,cargo:null,job:null});
    copy.step(.1);return p.energy;
  };
  assert.ok(measure(near)>measure(far));
  // Stock regrowth uses the same environmental multiplier as the field readout.
  const patch=createColony({saved:st}),trees=patch.state.entities.filter(s=>s.kind==='tree').slice(0,2);
  Object.assign(trees[0],near,{stock:0,regrowth:0});Object.assign(trees[1],far,{stock:0,regrowth:0});
  patch.step(.1);assert.ok(trees[0].regrowth<trees[1].regrowth);
});
  
test('invalid saves restart cleanly and an older partial resident record can resume its day',()=>{
  const original=createColony({seed:15});
  original.step(3);
  const saved=JSON.parse(JSON.stringify(original.state));
  for(const snapshot of [{schema:1}, {...saved,resources:null}, {...saved,residents:[]}]){
    const fresh=createColony({saved:snapshot});
    assert.equal(fresh.state.elapsed,0);
    fresh.step(2);
  }
  delete saved.stats;
  delete saved.residents[0].satiety;
  delete saved.residents[0].job;
  delete saved.entities[0].heading;
  const resumed=createColony({saved});
  assert.equal(resumed.state.elapsed,3);
  resumed.step(120);
  assert.ok(Number.isFinite(resumed.state.residents[0].satiety));
  assert.ok(Number.isFinite(resumed.state.entities[0].heading));
});

test('season changes are exact and progress is independent of frame packet size',()=>{
  const coarse=createColony({seed:21}),fine=createColony({seed:21});
  coarse.step(9);
  for(let i=0;i<540;i++)fine.step(1/60);
  assert.deepEqual(fine.state.resources,coarse.state.resources);
  assert.deepEqual(fine.state.residents.map(r=>[r.x,r.z,r.job]),coarse.state.residents.map(r=>[r.x,r.z,r.job]));
  assert.ok(Math.abs(fine.state.elapsed-9)<1e-7);
  for(const chapter of CHAPTERS){
    coarse.step(chapter.due-coarse.state.elapsed-.001);
    assert.equal(coarse.state.goal.id,chapter.id);
    coarse.step(.001);
    assert.ok(coarse.state.chapters.some(c=>c.id===chapter.id));
  }
  assert.equal(coarse.state.elapsed,900);
  assert.equal(coarse.state.ended,true);
});

test('individual residents respond on contact, protect cargo and do not restart their jobs on camera jitter',()=>{
  const g=createColony({seed:5}),r=g.state.residents[0];
  r.cargo={kind:'wood',amount:2};g.step(.1);
  const job=r.job,heading=r.heading,object={x:r.x+2,z:r.z+1,width:1,depth:1};
  g.setSilhouettes([object]);assert.equal(r.reaction.kind,'gift');
  assert.equal(r.heading,heading);
  const first=r.reaction;
  g.step(.1);g.setSilhouettes([{...object,x:object.x+.1}]);
  assert.equal(r.reaction,first);assert.equal(r.job,job);assert.equal(r.cargo.amount,2);
  g.command({type:'sound',level:.99,high:.95,mid:.2,low:.01});
  assert.equal(r.reaction.kind,'sound');
  g.command({type:'pet'});
  assert.equal(r.reaction.kind,'pet');assert.equal(r.job,job);
  g.command({type:'priority',resource:'stone'});
  assert.equal(g.state.priority,'stone');assert.equal(r.job,job);
});

test('the front door leads to a real bed, scaled to the same unit as the resident',()=>{
  const g=createColony({seed:8}),r=g.state.residents[0],home=g.state.entities.find(s=>s.kind==='home');
  assert.equal(KINDS.home.width,9.2*MODEL_SCALE);
  assert.equal(KINDS.home.depth,10.78*MODEL_SCALE);
  assert.equal(furniturePassage(home,home.x,home.z+3,RESIDENT_RADIUS),true);
  assert.equal(furniturePassage(home,home.x+2.5,home.z,RESIDENT_RADIUS),false);
  r.x=home.x;r.z=home.z+KINDS.home.depth/2+1;r.energy=.15;r.satiety=1;
  const bed={x:home.x-1.91,z:home.z+1.47};
  let slept=false,left=false;
  for(let i=0;i<500;i++){
    g.step(.1);
    if(r.activity==='rest'&&r.job.remaining<r.job.duration&&Math.hypot(r.x-bed.x,r.z-bed.z)<.22)slept=true;
    if(slept&&r.energy>.4&&Math.hypot(r.x-home.x,r.z-home.z)>KINDS.home.radius)left=true;
  }
  assert.ok(slept&&left);
});

test('local filter service consumes carried stone and prevents new fallout without clearing existing soil',()=>{
  const g=createColony({seed:19});g.command({type:'power',mode:'on'});g.step(150);
  const s=g.state,beacon=s.entities.find(e=>e.kind==='monolith'),unchanged=createColony({saved:s});
  Object.assign(s.ball,{x:beacon.x,z:beacon.z+beacon.radius+.72,cargo:{kind:'stone',amount:2}});
  g.command({type:'possess'});
  const interaction={type:'interact',kind:'serviceFilter',targetId:beacon.id},original=s.energy.pollution;
  assert.ok(g.ballInteractions().some(o=>o.kind==='serviceFilter'));assert.ok(g.command(interaction).ok);
  assert.equal(s.ball.cargo,null);assert.equal(s.energy.pollution,original);assert.equal(s.energy.filter,.30);
  assert.equal(g.command(interaction).ok,false);
  g.step(60);unchanged.step(60);
  assert.ok(s.energy.filter<.30);assert.ok(s.energy.pollution<unchanged.state.energy.pollution);
});

test('the same touch can comfort one resident and disturb another without cancelling rest or a delivery',()=>{
  const g=createColony({seed:4}),s=g.state,recipient=s.residents[0],sleeper=s.residents[1];
  const wood={kind:'wood',amount:2};recipient.cargo=wood;
  recipient.energy=.87;recipient.satiety=.85;recipient.mood=.63;
  sleeper.energy=.10;sleeper.satiety=.82;sleeper.mood=.53;g.step(.1);
  assert.equal(recipient.activity,'deliver');assert.equal(sleeper.activity,'rest');
  s.ball.x=recipient.x;s.ball.z=recipient.z;Object.assign(sleeper,{x:recipient.x+.55,z:recipient.z});
  const jobs=[recipient.job,sleeper.job],before=[recipient.mood,sleeper.mood];
  const distant=s.residents[2];Object.assign(distant,{x:-18,z:-13});const prior=distant.mood;
  const response=g.command({type:'pet'});assert.ok(response.ok);
  for(const r of [recipient,sleeper])assert.ok(response.message.includes(r.name));
  assert.equal(recipient.reaction.kind,'pet');assert.ok(recipient.mood>before[0]);assert.equal(recipient.cargo,wood);
  assert.equal(sleeper.reaction.kind,'withdraw');assert.ok(sleeper.mood<before[1]);
  assert.equal(recipient.job,jobs[0]);assert.equal(sleeper.job,jobs[1]);assert.equal(distant.mood,prior);
  assert.ok(!g.command({type:'pet'}).ok);
});

test('a nearby gift draws a glance without taking over a resident’s chosen work',()=>{
  const g=createColony({seed:5});g.step(.1);
  const action={type:'drop',shape:'round',x:13,z:11};
  const r=g.state.residents[2];Object.assign(r,{x:12,z:11});const before=r.job,task=r.task;
  assert.ok(g.command(action).ok);assert.equal(r.reaction.kind,'gift');
  assert.equal(r.job,before);assert.equal(r.task,task);
});

test('continuous generation, local demand control and an idle source leave different winter traces',()=>{
  const run=mode=>{const g=createColony({seed:19});g.command({type:'power',mode});g.step(ROUND_SECONDS);return g.state;};
  const on=run('on'),off=run('off'),autonomous=run('auto');
  assert.ok(on.energy.runSeconds>autonomous.energy.runSeconds&&autonomous.energy.runSeconds>off.energy.runSeconds);
  assert.ok(on.energy.pollution>autonomous.energy.pollution&&autonomous.energy.pollution>off.energy.pollution);
  assert.ok(on.energy.coldSeconds<off.energy.coldSeconds);
  assert.ok(on.energy.visits>0&&autonomous.energy.visits>0);assert.equal(off.energy.visits,0);
  assert.notEqual(on.ending.id,off.ending.id);
});

test('a previous scenario is left alone when a new winter settlement starts',()=>{
  const previous=createColony({seed:14}).state;previous.schema=2;previous.goal={id:'archived-season'};
  const before=JSON.stringify(previous),g=createColony({saved:previous});
  assert.equal(g.restored,false);assert.equal(JSON.stringify(previous),before);
  assert.equal(g.state.stage,0);assert.equal(g.state.elapsed,0);assert.equal(g.state.goal.id,'autumn');
  assert.equal(g.state.entities.filter(s=>s.kind==='monolith').length,1);
});

test('a family moves in from the edge when there is food and an open route to spare beds',()=>{
  const g=createColony({seed:19}),s=g.state;
  const home={type:'drop',shape:'block',x:-15,z:0,color:'#7a4d23'};
  s.resources.food=35;g.step(10);assert.equal(s.residents.length,6);
  assert.equal(g.command(home).kind,'home');
  const threshold=home.z+KINDS.home.depth/2+.2;
  g.setSilhouettes([{x:home.x,z:threshold,width:7,depth:.45}]);
  g.step(10);assert.equal(s.residents.length,6);
  g.setSilhouettes([]);s.resources.food=0;g.step(10);assert.equal(s.residents.length,6);
  s.resources.food=35;g.step(10);assert.equal(s.residents.length,9);
  const guests=s.residents.slice(6);assert.deepEqual(guests.map(r=>r.name),['茴香','阿栗','山岚']);
  assert.ok(guests.every(r=>Math.abs(r.x)>18&&r.task==='去新家认门'));
  const saved=createColony({saved:s});saved.step(35);
  assert.equal(saved.state.residents.length,9);
  assert.ok(saved.state.residents.slice(6).every(r=>Number.isFinite(r.pace)&&r.steps>1));
});
