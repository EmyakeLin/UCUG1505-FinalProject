/** Each world minute advances the residents by one second of their ordinary movements. */
import {DAY_STORY_SECONDS, STORY_MINUTES_PER_SECOND} from './exhibit-clock.mjs';
const CALENDAR_DAY=DAY_STORY_SECONDS;
export const ROUND_SECONDS=10*CALENDAR_DAY;
const gameHours=duration=>Math.round(duration*24/CALENDAR_DAY);
export const BEACON_RADIUS=22;
export const BACKGROUND_FALLOUT=.45;
export const BOUNDS = Object.freeze({minX:-20, maxX:20, minZ:-16, maxZ:16});
export const TECH = [
 {id:'joinery', name:'榫卯翻修', cost:6, requires:[], description:'木匠会用两份木料翻修老屋，让整座建筑重新投入使用。'},
 {id:'salvage', name:'分材拆解', cost:6, requires:[], description:'拆除旧建筑时，回收的木料和石材翻倍。'},
 {id:'grafting', name:'果林嫁接', cost:8, requires:[], description:'果树和菜圃更快恢复，采食时额外收获一份。'},
 {id:'husbandry', name:'栖地共养', cost:12, requires:['grafting'], description:'居民就近照料苔兽，苔兽会更快带回可食用的菌籽。'},
 {id:'guild', name:'工匠学堂', cost:12, requires:['joinery'], description:'作坊研究产生双倍心得，新建的居民建筑耐用一半以上。'},
 {id:'quarry', name:'石屑农床', cost:10, requires:['salvage'], description:'拆解建筑后，居民将场地改造成一块菜圃。'}
];
export const RESIDENT_RADIUS=.32;
export const MODEL_SCALE=RESIDENT_RADIUS/.46;
export const KINDS = {
 tree:{name:'果树',radius:1.05,capacity:7,recover:13},
 ore:{name:'矿脊',radius:1.1,capacity:8,recover:22},
 grazer:{name:'苔兽',radius:.72,capacity:4,recover:20},
 home:{name:'团团屋',width:9.2*MODEL_SCALE,depth:10.78*MODEL_SCALE,radius:10.78*MODEL_SCALE/2,life:325,wood:4,stone:2},
 monolith:{name:'供能巨碑',width:3.92*MODEL_SCALE,depth:3.92*MODEL_SCALE,radius:1.96*MODEL_SCALE},
 workshop:{name:'木工坊',width:7.1*MODEL_SCALE,depth:6.105*MODEL_SCALE,radius:7.10*MODEL_SCALE/2,life:300,wood:5,stone:3},
 garden:{name:'菜圃',width:7.4*MODEL_SCALE,depth:6.4*MODEL_SCALE,radius:7.40*MODEL_SCALE/2,life:220,wood:3,stone:1,capacity:7,recover:9}
};
const R = Object.freeze({
 schema:3, tick:.1, history:96, maxSites:100, eventFocus:2, maxPetMood:.13,
 homeCapacity:8, townRadius:12, buildSpacing:.65, residentRadius:RESIDENT_RADIUS,
 visitorRadius:.36, walkSpeed:1.8, carrySpeed:1.45, ballSpeed:2.7,
 acceleration:4.4, braking:4.8, turnRate:4.2, ballAcceleration:9, interactionGap:.64, possessTime:35, petInterval:8,
 gatherTime:2.6, deliveryTime:.65, buildTime:7.5, salvageTime:3.4, restTime:5.2,
 researchTime:14, strollTime:2.1, repairCost:2, repairAge:.68, salvageAge:.82,
 extraLife:1.55, moodBase:.65, foodNeed:.005, energyUse:.0036, foodFloor:.44,
 restFloor:.32, mealGain:.52, restGain:.62, wildRestGain:.35,
 start:{wood:5,stone:3,food:9,knowledge:6}, priorities:{wood:14,food:18,stone:8},
 scareVolume:.8, soundCooldown:7, noticeRadius:5.5, encouragementTime:12,
 pollinationRadius:5.5, pollinationBonus:1.4, hummingVolume:.1,
 maxSteps:160, catchUpLimit:ROUND_SECONDS,
 reactionSpan:1.15, attentionRadius:8, observerCooldown:2.8, reconsiderAfter:3.5,
 urgentEnergy:.19, urgentSatiety:.24, warmVisitTime:5,
 stoneHaulRadius:8,filterRequest:.26,illStrain:.68,recoveredStrain:.34
});
export const BODY_RADIUS={resident:R.residentRadius,ball:R.visitorRadius};
export const PET_RADIUS=R.noticeRadius;
export const TICK_SECONDS=R.tick;
const priorPoses=new WeakMap();
export function previousPose(actor){return priorPoses.get(actor);}
function recordPose(actor){
 let record=priorPoses.get(actor);
 if(!record){record={};priorPoses.set(actor,record);}
 record.x=actor.x;record.z=actor.z;record.heading=actor.heading;
}
const JOB={
 wander:'散步',eat:'去吃饭',rest:'回家休息',camp:'在树下小憩',
 gather:'采集',deliver:'运回物资',build:'营造',salvage:'拆解旧址',
 repair:'翻修房屋',study:'在作坊研究',visit:'拜访邻居',startle:'循声张望',warm:'到碑旁暖一暖',service:'到碑底装滤料'
};
export const CHAPTERS=[
 {id:'autumn',season:'暮秋',due:120,title:'日照渐短',description:'天黑得越来越早。屋子、果树和石料堆之间，居民还在走各自熟悉的路。',cold:.12,nextCold:.40},
 {id:'frost',season:'初霜',due:330,title:'第一次结霜',description:'路上开始消耗更多体力。碑旁还有余温时，疲惫的居民会自己选择去取暖，或回离得更近的家。',cold:.40,nextCold:.83},
 {id:'deepWinter',season:'深冬',due:600,title:'长夜',description:'越靠近巨碑，出门的人越容易暖和起来。碑底排出的灰也落在同一片土地上。',cold:.83,nextCold:1},
 {id:'thaw',season:'冬末',due:900,title:'向阳处融雪',description:'日照渐长。落灰的土地恢复得慢，果树和菜圃依各自的位置重新生长。',cold:1,nextCold:.22}
];
const INITIAL = [
 ['home',-6,3,36],['workshop',0,-6,158],
 ['garden',8,-3,50],['tree',-12,-6],['tree',-8,-10],['tree',11,5],
 ['ore',9,-7],['ore',-11,8],['grazer',-2,10],['monolith',5,6]
];
const PEOPLE=[
 ['奶团',0xffe8bf,'wood',1.02],['小雾',0xb9dcd9,'stone',.94],['桃桃',0xf2bcae,'food',1.07],
 ['豆豆',0xbfd291,'study',.96],['灯芯',0xf2ce8c,'build',1.04],['白芷',0xd9cbe5,'visit',.93]
];
const TRAVELERS=[['茴香',0xacdbb3,'food',.97],['阿栗',0xdbaf86,'wood',1.05],['山岚',0xbac6e7,'study',.94]];
const HOUSEHOLDS=[...PEOPLE,...TRAVELERS];
export const SHAPES={
 round:['tree','grazer','garden'],long:['ore','tree','workshop'],block:['home','tree','ore'],monolith:['monolith']
};
const COMMONS={x:0,z:0,radius:.35};
const HAND_REACH=1.45, HAND_RADIUS=.09;
const RESOURCE_NAMES={wood:'木料',food:'食物',stone:'石材'};
const DEATH_CAUSES={hunger:'长期饥饿',cold:'持续受冻',pollution:'长期吸入落灰'};
const PICKUP={gatherWood:'wood',gatherFood:'food',gatherStone:'stone'};
// Doorways, beds and work surfaces measured from the centered, uniformly scaled GLBs.
const BED_ROWS=[1.47,.18,-1.11,-2.39];
export function furniturePassage(site,x,z,r=RESIDENT_RADIUS){
 const lx=x-site.x,lz=z-site.z;
 if(site.kind==='home'){
  if(Math.abs(lx)<1.01-r&&lz>=-2.79+r)return true;
  return Math.abs(lx)<2.42-r&&BED_ROWS.some(row=>Math.abs(lz-row)<.70-r);
 }
 if(site.kind==='workshop')return Math.abs(lx+.16)<1.02-r&&lz>=-.79+r;
 if(site.kind==='garden')return Math.abs(lx+.20)<.94-r&&lz>=-.51+r;
 return false;
}
// Rectangular GLB foundations and round natural sites use their measured shapes.
function footprintsOverlap(a,b,clearance){
 const first=KINDS[a.kind],second=KINDS[b.kind];
 const dx=Math.abs(a.x-b.x)-(first?.width||0)/2-(second?.width||0)/2;
 const dz=Math.abs(a.z-b.z)-(first?.depth||0)/2-(second?.depth||0)/2;
 const margin=clearance+(first?.width?0:a.radius)+(second?.width?0:b.radius);
 return dx<=0&&dz<=0||Math.hypot(Math.max(0,dx),Math.max(0,dz))<margin;
}
function doorstep(site){
 return {x:site.x+(site.kind==='garden'?-.21:0),z:site.z+KINDS[site.kind].depth/2+R.interactionGap,radius:RESIDENT_RADIUS};
}
const TAU=2*Math.PI;
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const unit=n=>clamp(n,0,1);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const bounded=(n,lo,hi,r)=>clamp(n,lo+r,hi-r);
const active=site=>site.life===0||site.age<site.life;
const knows=(state,id)=>state.tech.includes(id);
const finite=Number.isFinite;
const good=(message='')=>({ok:true,message});
const bad=message=>({ok:false,message});
const INITIAL_STATS={built:0,recycled:0,harvested:0,repairs:0,welcomed:0,withdrew:0};
function chapterAt(seconds){
 const stage=CHAPTERS.findIndex(chapter=>seconds<chapter.due);
 return stage<0?CHAPTERS.length-1:stage;
}
export function siteExposure(monolith,point){
 if(!monolith)return 0;
 return unit(1-Math.max(0,distance(monolith,point)-monolith.radius)/BEACON_RADIUS);
}
export function beaconExposure(state,point,sources=state.entities){
 let coverage=0;
 for(const s of sources)if(s.kind==='monolith')coverage=Math.max(coverage,siteExposure(s,point));
 return coverage;
}
export function cropRegrowthFactor(state,site,sources){
 if(!['tree','garden'].includes(site.kind))return 1;
 const fallout=state.energy.pollution*(BACKGROUND_FALLOUT+(1-BACKGROUND_FALLOUT)*beaconExposure(state,site,sources));
 return (1-.32*state.energy.demand)*(1-.97*fallout);
}
function initialEnergy(){
 return {mode:'auto',running:false,warmth:.15,pollution:0,filter:0,demand:CHAPTERS[0].cold,
  coldSeconds:0,visits:0,runSeconds:0,cleaned:0};
}
function phaseRecord(state){
 return {...CHAPTERS[state.stage],initialVisits:state.energy.visits,initialCold:state.energy.coldSeconds};
}
function restoreState(snapshot){
 if(snapshot?.schema!==R.schema)return null;
 const whole=n=>Number.isSafeInteger(n)&&n>=0;
 const named=value=>typeof value==='string'&&value.length>0;
 const point=value=>value&&finite(value.x)&&finite(value.z)&&
  value.x>=BOUNDS.minX&&value.x<=BOUNDS.maxX&&value.z>=BOUNDS.minZ&&value.z<=BOUNDS.maxZ;
 const fraction=n=>finite(n)&&n>=0&&n<=1;
 const arrayOf=(xs,test)=>Array.isArray(xs)&&xs.every(test);
 const fromCatalog=(catalog,id)=>typeof id==='string'&&Object.hasOwn(catalog,id);
 const s=snapshot;
 const deceased=s.deceased===undefined?[]:s.deceased,extinct=s.ending?.id==='extinction';
 if(!whole(s.round)||s.round<1||!finite(s.elapsed)||s.elapsed<0||s.elapsed>ROUND_SECONDS||
   !whole(s.serial)||!whole(s.seed)||!whole(s.stage)||s.stage>=CHAPTERS.length||
   typeof s.ended!=='boolean'||s.ended!==(s.elapsed===ROUND_SECONDS||extinct)||
   !Object.keys(R.start).every(k=>whole(s.resources?.[k]))||
   !point(s.ball)||!arrayOf(s.tech,id=>TECH.some(t=>t.id===id))||
   !arrayOf(s.residents,p=>point(p)&&named(p.id)&&named(p.name)&&fraction(p.energy)&&fraction(p.mood))||
   !arrayOf(deceased,p=>point(p)&&named(p.id)&&named(p.name)&&finite(p.time)&&p.time>=0&&p.time<=s.elapsed+1e-9&&fromCatalog(DEATH_CAUSES,p.cause))||
   extinct!==(s.residents.length===0)||extinct&&!deceased.length||
   !arrayOf(s.entities,e=>point(e)&&named(e.id)&&fromCatalog(KINDS,e.kind)&&finite(e.age)&&e.age>=0)||
   !arrayOf(s.events,e=>point(e)&&whole(e.id)&&named(e.text)&&whole(e.round)&&finite(e.time)&&finite(e.weight)))return null;
 const ids=[...s.residents,...deceased].map(p=>p.id);
 if(new Set(ids).size!==ids.length)return null;
 // Extinction can end the outgoing season on its very last tick, before a new season opens.
 const stage=extinct?s.stage:chapterAt(s.elapsed),e=s.energy;
 if(stage!==s.stage||s.elapsed<(CHAPTERS[stage-1]?.due??0)||s.elapsed>CHAPTERS[stage].due||
   s.goal?.id!==CHAPTERS[stage].id||!e||!['on','off','auto'].includes(e.mode)||
   typeof e.running!=='boolean'||![e.warmth,e.pollution,e.filter,e.demand].every(fraction)||
   ![e.visits,e.cleaned].every(whole)||![e.coldSeconds,e.runSeconds,s.goal.initialCold].every(n=>finite(n)&&n>=0)||
   !whole(s.goal.initialVisits)||!Array.isArray(s.chapters))return null;
 const copy=structuredClone(s);
 copy.deceased??=[];
 copy.lifeElapsed=finite(s.lifeElapsed)&&s.lifeElapsed>=0?s.lifeElapsed:s.elapsed;
 // Earlier saves timestamped reactions and movement using real seconds.
 copy.actionElapsed=finite(s.actionElapsed)&&s.actionElapsed>=0?s.actionElapsed:copy.lifeElapsed;
 copy.season=CHAPTERS[stage].season;
 copy.goal={...phaseRecord(copy),initialCold:s.goal.initialCold,initialVisits:s.goal.initialVisits};
 copy.priority=Object.hasOwn(R.priorities,s.priority)?s.priority:null;
 copy.ending=s.ended?s.ending:null;
 copy.summary=typeof copy.summary==='string'?copy.summary:'';
 copy.discoveries=arrayOf(copy.discoveries,named)?copy.discoveries:[];
 for(const prop of ['stats','roundStart']){
  copy[prop]=Object.fromEntries(Object.keys(INITIAL_STATS).map(k=>[k,whole(copy[prop]?.[k])?copy[prop][k]:0]));
 }
 copy.petAfter=finite(copy.petAfter)?copy.petAfter:0;
 copy.soundAfter=finite(copy.soundAfter)?copy.soundAfter:0;
 for(const e of copy.entities){
  const def=KINDS[e.kind];
  e.radius=def.radius;e.life=def.life?(finite(e.life)&&e.life>0?e.life:def.life):0;
  e.capacity=def.capacity||0;e.stock=whole(e.stock)?Math.min(e.stock,e.capacity):e.capacity;
  e.regrowth=fraction(e.regrowth)?e.regrowth:0;e.heading=def.life?0:finite(e.heading)?e.heading:0;
  e.originX=finite(e.originX)?e.originX:e.x;e.originZ=finite(e.originZ)?e.originZ:e.z;
 }
 const sources=copy.entities.filter(site=>site.kind==='monolith');
 for(const site of sources)if(!fraction(site.filter))site.filter=copy.energy.filter/sources.length;
 copy.energy.filter=sources.length?sources.reduce((sum,site)=>sum+site.filter,0)/sources.length:0;
 for(const [i,p] of copy.residents.entries()){
  const model=HOUSEHOLDS.find(([name])=>name===p.name)||PEOPLE[i%PEOPLE.length];
  p.preference=model[2];p.pace=model[3];p.color=whole(p.color)?p.color:model[1];p.heading=finite(p.heading)?p.heading:0;
  p.satiety=fraction(p.satiety)?p.satiety:.65;
  p.acted=whole(p.acted)?p.acted:0;p.steps=finite(p.steps)?p.steps:0;
  p.encouragedUntil=finite(p.encouragedUntil)?p.encouragedUntil:0;
  p.attendedAt=finite(p.attendedAt)?p.attendedAt:-R.observerCooldown;
  if(!p.reaction||!point(p.reaction)||!finite(p.reaction.until)||p.reaction.until<=copy.actionElapsed)p.reaction=null;
  if(!p.cargo||!fromCatalog(R.priorities,p.cargo.kind)||!whole(p.cargo.amount)||p.cargo.amount===0)p.cargo=null;
  const job=p.job;
  if(!job||!fromCatalog(JOB,job.activity)||!point(job.dest)||!finite(job.remaining)||
    job.activity==='build'&&(!fromCatalog(KINDS,job.kind)||!KINDS[job.kind].life||!point(job.spot))||
    job.activity==='gather'&&!fromCatalog(R.priorities,job.resource))p.job=null;
  p.activity=p.job?.activity||'wander';p.task=p.job?.label||JOB[p.activity];
  p.warmVisits=whole(p.warmVisits)?p.warmVisits:0;
  p.strain=fraction(p.strain)?p.strain:0;p.health=fraction(p.health)?p.health:1;
  p.harm=Object.fromEntries(Object.keys(DEATH_CAUSES).map(cause=>[cause,
   finite(p.harm?.[cause])&&p.harm[cause]>=0?p.harm[cause]:0]));
  p.threat=fromCatalog(DEATH_CAUSES,p.threat)?p.threat:null;p.recovering=!!p.recovering;
  p.ailing=!!p.ailing&&(p.strain>R.recoveredStrain||p.health<1);
 }
 copy.ball.heading=finite(copy.ball.heading)?copy.ball.heading:0;
 copy.ball.mood=fraction(copy.ball.mood)?copy.ball.mood:R.moodBase;
 copy.ball.energy=fraction(copy.ball.energy)?copy.ball.energy:1;
 const parcel=copy.ball.cargo;
 copy.ball.cargo=parcel&&fromCatalog(RESOURCE_NAMES,parcel.kind)&&whole(parcel.amount)&&
   parcel.amount>=1&&parcel.amount<=2?{kind:parcel.kind,amount:parcel.amount}:null;
 copy.ball.lastAction=null;
 const pending=s.actionCarry??s.carry;
 copy.actionCarry=finite(pending)&&pending>=0&&pending<R.tick?pending:0;
 copy.calendarCarry=finite(s.calendarCarry)&&s.calendarCarry>=0&&s.calendarCarry<=s.elapsed?s.calendarCarry:copy.actionCarry;
 delete copy.carry;
 return copy;
}

export function createColony(options={}) {
 const restored=restoreState(options.saved);
 const state=restored || {
  schema:R.schema, seed:(options.seed??Math.floor(Math.random()*0xffffffff))>>>0, serial:0,
  round:1,elapsed:0,lifeElapsed:0,actionElapsed:0,actionCarry:0,calendarCarry:0,ended:false,season:CHAPTERS[0].season,summary:'',stage:0,goal:null,
  chapters:[],ending:null,priority:null,energy:initialEnergy(),
  resources:{...R.start},tech:[],entities:[],residents:[],deceased:[],events:[],discoveries:[],
  stats:{...INITIAL_STATS},roundStart:null,
  ball:{x:0,z:2,heading:0,mood:R.moodBase,energy:.8,possessed:0,cargo:null,lastAction:null},
  signal:{low:0,mid:0,high:0,level:0}, petAfter:0, soundAfter:0
 };
 let boxes=[], revision=0, movement={x:0,z:0}, routes=new Map(), grids=new Map();
 let beacons=state.entities.filter(s=>s.kind==='monolith');
 const temporaryAvoid=new Map();
 const strideSpeeds=new WeakMap();
 state.ball.possessed=0;
 state.signal={low:0,mid:0,high:0,level:0};
 const now=()=>state.actionElapsed;
 function random(){state.seed=(Math.imul(state.seed,1664525)+1013904223)>>>0;return state.seed/0x100000000;}
 function notice(text,at=COMMONS,weight=R.eventFocus,subject=null,kind=null){
  state.events.push({id:++state.serial,round:state.round,time:state.elapsed,text,x:at.x,z:at.z,weight,subject,kind});
  if(state.events.length>R.history)state.events.shift();
 }
 function changedTerrain(){revision++;routes.clear();grids.clear();beacons=state.entities.filter(s=>s.kind==='monolith');}
 function makeSite(kind,x,z,{age=0,builder=null}={}){
  const def=KINDS[kind],id='site-'+(++state.serial);
  const site={id,kind,x,z,age,life:(def.life||0)*(builder&&knows(state,'guild')?R.extraLife:1),
   radius:def.radius,capacity:def.capacity||0,stock:def.capacity||0,regrowth:0,
   heading:def.life?0:random()*TAU,originX:x,originZ:z,builder};
  if(kind==='monolith')site.filter=0;
  state.entities.push(site);changedTerrain();if(kind==='monolith')updateFilterReading();return site;
 }
 function newGoal(){
  state.goal=phaseRecord(state);state.season=state.goal.season;
 }
 function beginRound(){
  state.stage=0;state.ended=false;state.summary='';state.elapsed=0;
  state.roundStart={...state.stats};newGoal();
  notice('日照渐短，居民和巨碑一起迎来第一个冬天。',state.entities.find(s=>s.kind==='monolith'),6);
 }
 function addResident(spec,point){
  const [name,color,preference,pace]=spec;
  const lifetime=[...state.residents,...state.deceased];
  let number=lifetime.length;
  while(lifetime.some(p=>p.id==='resident-'+number))number++;
  const person={id:'resident-'+number,name,color,preference,pace,
   x:point.x,z:point.z,mood:.56+random()*.22,energy:.64+random()*.28,
   satiety:.58+random()*.35,heading:random()*TAU,task:JOB.wander,activity:'wander',job:null,
   cargo:null,acted:0,steps:0,warmVisits:0,strain:0,health:1,harm:{hunger:0,cold:0,pollution:0},
   threat:null,recovering:false,ailing:false,encouragedUntil:0,attendedAt:-R.observerCooldown,reaction:null};
  state.residents.push(person);return person;
 }
 if(!restored){
  for(const [kind,x,z,age] of INITIAL)makeSite(kind,x,z,{age});
  for(const [i,spec] of PEOPLE.entries()){
   const a=i*TAU/PEOPLE.length;
   addResident(spec,{x:Math.sin(a)*3,z:Math.cos(a)*3});
  }
  beginRound();
 }
 function setSilhouettes(items=[],notify=true){
  const next=[];
  for(const b of Array.isArray(items)?items:[]){
   if(!b||![b.x,b.z,b.width,b.depth].every(finite)||b.width<=0||b.depth<=0)continue;
   const box={x:b.x,z:b.z,width:b.width,depth:b.depth},f=b.footprint;
   if(f&&Number.isInteger(f.cols)&&f.cols>0&&f.cols<=30&&Array.isArray(f.lines)
    &&f.lines.length>0&&f.lines.length<=32&&f.lines.every(row=>Number.isInteger(row)&&row>=0&&row<2**f.cols)){
    box.footprint={cols:f.cols,lines:f.lines.slice()};
   }
   next.push(box);
  }
  const same=(b,old)=>{
   if(!['x','z','width','depth'].every(k=>Math.abs(b[k]-old[k])<.06))return false;
   const f=b.footprint,g=old.footprint;
   if(!f||!g)return f===g;
   return f.cols===g.cols&&f.lines.length===g.lines.length&&f.lines.every((row,i)=>row===g.lines[i]);
  };
  if(next.length===boxes.length&&next.every((b,i)=>same(b,boxes[i])))return;
  if(notify&&!state.ended)for(const b of next){
   if(!boxes.some(old=>distance(old,b)<Math.max(old.width,old.depth,b.width,b.depth)))react('gift',b);
  }
  boxes=next;changedTerrain();
 }
 function inBox(p,b,r){
  if(Math.abs(p.x-b.x)>=b.width/2+r||Math.abs(p.z-b.z)>=b.depth/2+r)return false;
  if(!b.footprint)return true;
  // Test only the measured cells reached by this body's circular footprint.
  // A ring's empty center and the inside elbow of an L remain walkable.
  const {cols,lines}=b.footprint,rows=lines.length,dx=b.width/cols,dz=b.depth/rows;
  const x=p.x-b.x+b.width/2,z=p.z-b.z+b.depth/2;
  const left=Math.max(0,Math.floor((x-r)/dx)),right=Math.min(cols-1,Math.floor((x+r)/dx));
  const top=Math.max(0,Math.floor((z-r)/dz)),bottom=Math.min(rows-1,Math.floor((z+r)/dz));
  for(let row=top;row<=bottom;row++){
   if(!lines[row])continue;
   const distanceZ=Math.max(row*dz-z,z-(row+1)*dz,0);
   for(let col=left;col<=right;col++){
    if(!(lines[row]&(1<<col)))continue;
    const distanceX=Math.max(col*dx-x,x-(col+1)*dx,0);
    if(distanceX*distanceX+distanceZ*distanceZ<=r*r)return true;
   }
  }
  return false;
 }
 function walkable(x,z,r=R.residentRadius){
  if(x<BOUNDS.minX+r||x>BOUNDS.maxX-r||z<BOUNDS.minZ+r||z>BOUNDS.maxZ-r)return false;
  for(const b of boxes)if(inBox({x,z},b,r))return false;
  for(const s of state.entities){
   if(s.kind==='grazer')continue;
   if(Math.abs(x-s.x)<s.radius+r&&footprintsOverlap(s,{x,z,radius:r},0)&&!furniturePassage(s,x,z,r))return false;
  }
  return true;
 }
 function siteFits(kind,x,z){
  const def=KINDS[kind],candidate={kind,x,z,radius:def.radius},r=def.radius+R.buildSpacing;
  const halfX=(def.width?def.width/2:def.radius)+R.buildSpacing,halfZ=(def.depth?def.depth/2:def.radius)+R.buildSpacing;
  if(x<BOUNDS.minX+halfX||x>BOUNDS.maxX-halfX||z<BOUNDS.minZ+halfZ||z>BOUNDS.maxZ-halfZ)return false;
  if(footprintsOverlap(candidate,COMMONS,R.buildSpacing))return false;
  if(boxes.some(b=>inBox({x,z},b,r)))return false;
  const door=def.depth?doorstep(candidate):null;
  if(door&&door.z>BOUNDS.maxZ-door.radius)return false;
  return state.entities.every(e=>!footprintsOverlap(candidate,e,R.buildSpacing)&&
   !(door&&e.kind!=='grazer'&&footprintsOverlap(e,door,0))&&
   !(KINDS[e.kind].depth&&footprintsOverlap(candidate,doorstep(e),0)));
 }
 function lot(kind,center,limit=R.townRadius){
  for(let i=0;i<R.maxSteps;i++){
   const a=random()*TAU,d=Math.sqrt(random())*limit;
   const x=center.x+Math.sin(a)*d,z=center.z+Math.cos(a)*d;
   if(siteFits(kind,x,z))return {x,z};
  }
  return null;
 }
 function nearest(items,person){let best=null,dist=Infinity;for(const e of items){const d=distance(e,person);if(d<dist){best=e;dist=d;}}return best;}
 function access(person,s){
  const radius=person===state.ball?BODY_RADIUS.ball:RESIDENT_RADIUS;
  if(KINDS[s.kind]?.life){
   const approach=doorstep(s);
   if(walkable(approach.x,approach.z,radius))return approach;
  }
  if(!s.radius&&walkable(s.x,s.z,radius))return {x:s.x,z:s.z};
  const start=Math.atan2(person.x-s.x,person.z-s.z);
  for(const offset of [0,.5,-.5,1,-1,1.6,-1.6,2.4,-2.4,Math.PI]){
   const a=start+offset,d=(s.radius||0)+R.interactionGap;
   const x=s.x+Math.sin(a)*d,z=s.z+Math.cos(a)*d;
   if(walkable(x,z,radius))return {x,z};
  }
  return null;
 }
 const columns=BOUNDS.maxX-BOUNDS.minX+1,rows=BOUNDS.maxZ-BOUNDS.minZ+1,cellCount=columns*rows;
 const gridX=i=>i%columns+BOUNDS.minX,gridZ=i=>Math.floor(i/columns)+BOUNDS.minZ;
 function getGrid(radius){
  if(!grids.has(radius)){
   const cells=new Uint8Array(cellCount);
   for(let i=0;i<cellCount;i++)cells[i]=walkable(gridX(i),gridZ(i),radius)?1:0;
   grids.set(radius,cells);
  }
  return grids.get(radius);
 }
 function segmentClear(from,to,radius=R.residentRadius,interval=.32){
  const n=Math.max(1,Math.ceil(distance(from,to)/interval));
  for(let i=1;i<=n;i++)if(!walkable(from.x+(to.x-from.x)*i/n,from.z+(to.z-from.z)*i/n,radius))return false;
  return true;
 }
 function gridCell(point,grid,radius){
  const col=Math.round(point.x-BOUNDS.minX),row=Math.round(point.z-BOUNDS.minZ);
  let best=-1,dist=Infinity;
  for(let dz=-2;dz<=2;dz++)for(let dx=-2;dx<=2;dx++){
   const x=col+dx,z=row+dz,i=z*columns+x;
   if(x<0||x>=columns||z<0||z>=rows||!grid[i])continue;
   const p={x:gridX(i),z:gridZ(i)},d=distance(point,p);
   if(d<dist&&segmentClear(point,p,radius)){dist=d;best=i;}
  }
  return best;
 }
 function pathfind(from,to,radius){
  if(segmentClear(from,to,radius))return [to];
  const grid=getGrid(radius),start=gridCell(from,grid,radius),goal=gridCell(to,grid,radius);
  if(start<0||goal<0)return [];
  const queue=new Int16Array(cellCount),prev=new Int16Array(cellCount).fill(-1);
  let head=0,end=1;queue[0]=start;prev[start]=start;
  while(head<end&&prev[goal]<0){
   const here=queue[head++];
   for(const next of [here-1,here+1,here-columns,here+columns]){
    if(next<0||next>=cellCount||!grid[next]||prev[next]>=0)continue;
    if(!segmentClear({x:gridX(here),z:gridZ(here)},{x:gridX(next),z:gridZ(next)},radius))continue;
    prev[next]=here;queue[end++]=next;
   }
  }
  if(prev[goal]<0)return [];
  const route=[to];for(let n=goal;;n=prev[n]){route.push({x:gridX(n),z:gridZ(n)});if(n===start)break;}
  route.reverse();
  // String-pull the grid route, then round each corner only inside clear floor.
  const corners=[from];
  for(let i=0;i<route.length;){
   let next=route.length-1;
   while(next>i&&!segmentClear(corners.at(-1),route[next],radius))next--;
   corners.push(route[next]);i=next+1;
  }
  const points=[];
  for(let i=1;i<corners.length-1;i++){
   const a=corners[i-1],b=corners[i],c=corners[i+1];
   const incoming=distance(a,b),outgoing=distance(b,c);
   const cut=Math.min(.58,incoming*.4,outgoing*.4);
   if(cut<.05){points.push(b);continue;}
   const left={x:b.x+(a.x-b.x)*cut/incoming,z:b.z+(a.z-b.z)*cut/incoming};
   const right={x:b.x+(c.x-b.x)*cut/outgoing,z:b.z+(c.z-b.z)*cut/outgoing};
   const mid={x:(left.x+2*b.x+right.x)/4,z:(left.z+2*b.z+right.z)/4};
   if(segmentClear(left,mid,radius)&&segmentClear(mid,right,radius))points.push(left,mid,right);
   else points.push(b);
  }
  points.push(to);
  return points;
 }
 function relocate(actor,radius=R.residentRadius){
  if(walkable(actor.x,actor.z,radius))return;
  for(let d=.5;d<16;d+=.5)for(let i=0;i<16;i++){
   const x=actor.x+d*Math.sin(i*TAU/16),z=actor.z+d*Math.cos(i*TAU/16);
   if(walkable(x,z,radius)){actor.x=x;actor.z=z;return;}
  }
 }
 function advance(actor,dest,pace,dt){
  let cached=routes.get(actor.id);
  if(!cached||cached.revision!==revision||distance(cached.goal,dest)>.9){
   const radius=actor===state.ball?BODY_RADIUS.ball:RESIDENT_RADIUS;
   relocate(actor,radius);
   cached={revision,goal:{...dest},points:pathfind(actor,dest,radius)};
   routes.set(actor.id,cached);
  }
  const points=cached.points;
  while(points.length&&distance(actor,points[0])<.0001)points.shift();
  if(!points.length){strideSpeeds.delete(actor);return distance(actor,dest)<.95?'arrived':'blocked';}
  const angle=Math.atan2(points[0].x-actor.x,points[0].z-actor.z);
  const turn=Math.atan2(Math.sin(angle-actor.heading),Math.cos(angle-actor.heading));
  actor.heading+=clamp(turn,-R.turnRate*dt,R.turnRate*dt);
  const turnPace=pace*(1-.72*Math.abs(turn)/Math.PI);
  const speed=strideSpeeds.get(actor)||0;
  // Allow for this tick's travel before reserving the distance to brake to rest.
  const remaining=distance(actor,points[0])+distance(points[0],cached.goal);
  const halfBrake=R.braking*dt*.5;
  const stoppingPace=Math.max(0,Math.sqrt(Math.max(0,halfBrake**2+2*R.braking*remaining-2*halfBrake*speed))-halfBrake);
  const target=Math.min(turnPace,stoppingPace);
  const nextSpeed=speed+clamp(target-speed,-R.braking*dt,R.acceleration*dt);
  strideSpeeds.set(actor,nextSpeed);
  let travel=(speed+nextSpeed)*.5*dt;
  while(travel>0&&cached.points.length){
   const p=cached.points[0],len=distance(actor,p);
   if(len<.0001){cached.points.shift();continue;}
   const ds=Math.min(len,travel),dx=(p.x-actor.x)/len,dz=(p.z-actor.z)/len;
   actor.x+=dx*ds;actor.z+=dz*ds;
   travel-=ds;if(ds>=len)cached.points.shift();
  }
  if(!points.length)strideSpeeds.delete(actor);
  return cached.points.length?'walking':'arrived';
 }
 function bedPoint(home,index){
  return {x:home.x+(index%2?1.91:-1.91),z:home.z+BED_ROWS[Math.floor(index/2)]};
 }
 function availableBeds(home){
  const door=doorstep(home);
  if(!walkable(door.x,door.z))return [];
  const beds=[];
  for(let i=0;i<R.homeCapacity;i++){
   const bed=bedPoint(home,i),turn={x:home.x,z:bed.z};
   if(segmentClear(door,turn)&&segmentClear(turn,bed))beds.push(i);
  }
  return beds;
 }
 function workPoint(person,activity,site){
  let interior;
  if(site.kind==='home'&&activity==='rest'){
   const beds=availableBeds(site),first=state.residents.indexOf(person)%R.homeCapacity;
   const reserved=state.residents.filter(other=>other!==person&&other.job?.activity==='rest'&&other.job.siteId===site.id);
   const bed=beds.map(i=>(i-first+R.homeCapacity)%R.homeCapacity).sort((a,b)=>a-b)
    .map(offset=>bedPoint(site,(first+offset)%R.homeCapacity)).find(b=>!reserved.some(other=>distance(b,other.job.dest)<.12));
   if(!bed)return {dest:null};
   interior=bed;
  }else if(site.kind==='home'&&['eat','visit'].includes(activity))interior={x:site.x,z:site.z-.41};
  else if(site.kind==='workshop'&&activity==='study')interior={x:site.x-.31,z:site.z-.39};
  else if(site.kind==='garden'&&activity==='gather')interior={x:site.x-.31,z:site.z+.61};
  if(interior&&walkable(interior.x,interior.z)){
   const door=access(person,site);
   const turn={x:site.x,z:interior.z};
   if(door&&segmentClear(door,turn)&&segmentClear(turn,interior))return {dest:interior,door,turn};
  }
  return {dest:access(person,site)};
 }
 function assign(person,activity,site,seconds,extra={}){
  const {dest,door,turn}=workPoint(person,activity,site);
  if(!dest)return false;
  person.job={activity,siteId:site.id||null,dest,remaining:seconds,duration:seconds,...extra};
  if(door&&turn){person.job.via=[door,turn];person.job.exit=[turn,door];}
  person.activity=activity;person.task=extra.label||JOB[activity];routes.delete(person.id);
  return true;
 }
 const siteById=id=>state.entities.find(s=>s.id===id);
 function openSites(resident,filter){
  return state.entities.filter(s=>filter(s)&&(temporaryAvoid.get(resident.id+'/'+s.id)||0)<=now());
 }
 function idle(r){r.job=null;r.activity='wander';r.task=JOB.wander;routes.delete(r.id);}
 const reconsiderable=r=>!r.cargo&&(!r.job||['wander','visit'].includes(r.activity)||
  r.activity==='gather'&&r.job.remaining>=r.job.duration*.9);
 function react(kind,point,{subject=null,radius=R.attentionRadius}={}){
  const observers=state.residents.filter(r=>distance(r,point)<=radius).sort((a,b)=>distance(a,point)-distance(b,point));
  for(const r of observers){
   if(kind===r.reaction?.kind&&now()-r.attendedAt<R.observerCooldown)continue;
   r.reaction={kind,x:point.x,z:point.z,subject,started:now(),until:now()+R.reactionSpan};
   r.attendedAt=now();
  }
  return observers;
 }
 function shiftWork(r){
  if(!reconsiderable(r)||r.nextChoice>now())return;
  idle(r);r.nextChoice=now()+R.reconsiderAfter;chooseJob(r);
 }
 function randomWalk(r){
  const a=random()*TAU,d=2+random()*6;
  const pt={x:bounded(r.x+Math.sin(a)*d,BOUNDS.minX,BOUNDS.maxX,1),z:bounded(r.z+Math.cos(a)*d,BOUNDS.minZ,BOUNDS.maxZ,1)};
  if(!assign(r,'wander',pt,R.strollTime))assign(r,'wander',{x:r.x,z:r.z},R.strollTime);
 }
 function chooseJob(r){
  const homes=openSites(r,s=>s.kind==='home'&&active(s));
  const home=nearest(homes,r)||COMMONS;
  if(r.ailing){
   if(r.satiety<R.foodFloor&&state.resources.food>0&&assign(r,'eat',home,2))return;
   if(r.satiety<R.foodFloor){
    // A sick resident can eat at a nearby food source even when no one is well enough to deliver.
    const nearby=nearest(openSites(r,s=>['tree','garden','grazer'].includes(s.kind)&&active(s)&&s.stock>0&&distance(r,s)<=6),r);
    if(nearby&&assign(r,'eat',nearby,2,{forage:true,label:'就近找点吃的'}))return;
   }
   for(const house of homes.sort((a,b)=>distance(r,a)-distance(r,b)))if(assign(r,'rest',house,R.restTime,{label:'在屋里休养'}))return;
   if(state.energy.warmth>.28&&state.energy.demand>.40){
    const source=nearest(openSites(r,s=>s.kind==='monolith'),r);
    if(source&&assign(r,'warm',source,R.warmVisitTime,{label:'靠着碑脚的余温休养'}))return;
   }
   if(assign(r,'camp',COMMONS,R.restTime,{label:'停下脚步休养'}))return;
   return;
  }
  if(r.cargo){
   const target=siteById(r.cargo.filterFor);
   if(target?.kind==='monolith'&&r.cargo.kind==='stone'&&target.filter<.85&&
      !(temporaryAvoid.get(r.id+'/'+target.id)>now())&&assign(r,'service',target,2))return;
   // Houses can temporarily receive a load when a tabletop object cuts off the common depot.
   const depotClear=(temporaryAvoid.get(r.id+'/commons')||0)<=now();
   if(depotClear&&assign(r,'deliver',COMMONS,R.deliveryTime,{toDepot:true}))return;
   if(assign(r,'deliver',home,R.deliveryTime))return;
   randomWalk(r);return;
  }
  if(r.satiety<R.foodFloor&&state.resources.food>0&&assign(r,'eat',home,2))return;
  const beacon=nearest(openSites(r,s=>s.kind==='monolith'),r),heat=state.energy;
  const prefersWarmth=beacon&&heat.warmth>.28&&heat.demand>.35&&r.energy<.49&&
   distance(r,beacon)<distance(r,home)+2.5+heat.warmth*4;
  if(prefersWarmth&&assign(r,'warm',beacon,R.warmVisitTime))return;
  if(r.energy<R.restFloor){
   for(const house of homes.sort((a,b)=>distance(r,a)-distance(r,b)))if(assign(r,'rest',house,R.restTime))return;
   if(assign(r,'camp',COMMONS,R.restTime))return;
  }
  const occupied=new Set(state.residents.filter(p=>p!==r&&p.job).map(p=>p.job.siteId));
  // A short stone route lets residents maintain that particular monolith.
  if(beacons.length&&heat.pollution>=R.filterRequest&&beacons.some(site=>site.filter<.08)&&
    !state.residents.some(p=>p!==r&&(p.cargo?.filterFor||p.job?.filterFor))){
   const quarries=openSites(r,s=>s.kind==='ore'&&s.stock>0&&!occupied.has(s.id));
   for(const ore of quarries.sort((a,b)=>distance(r,a)-distance(r,b))){
    const target=nearest(beacons.filter(site=>site.filter<.08&&!(temporaryAvoid.get(r.id+'/'+site.id)>now())),ore);
    if(target&&distance(ore,target)<=R.stoneHaulRadius&&assign(r,'gather',ore,R.gatherTime,
      {resource:'stone',filterFor:target.id,label:'采石给巨碑换滤料'}))return;
   }
  }
  const aged=nearest(openSites(r,s=>s.life>0&&s.age/s.life>=R.repairAge&&!occupied.has(s.id)),r);
  if(aged){
   if(active(aged)&&state.resources.wood>=R.repairCost&&knows(state,'joinery')&&assign(r,'repair',aged,R.salvageTime))return;
   if((!active(aged)||aged.age/aged.life>=R.salvageAge&&state.resources.wood<R.priorities.wood)&&assign(r,'salvage',aged,R.salvageTime))return;
  }
  const existing=state.entities.filter(active),buildJobs=state.residents.filter(p=>p.job?.activity==='build');
  const required={home:Math.ceil(state.residents.length/R.homeCapacity),workshop:1,garden:2};
  const wanted=Object.keys(required).find(kind=>existing.filter(s=>s.kind===kind).length+buildJobs.filter(p=>p.job.kind===kind).length<required[kind]);
  if(wanted&&buildJobs.length===0){
   const d=KINDS[wanted],have=state.resources;
   if(have.wood>=d.wood&&have.stone>=d.stone&&state.entities.length<R.maxSites){
    const spot=lot(wanted,COMMONS);
    if(spot&&assign(r,'build',spot,R.buildTime,{kind:wanted,spot,label:'搭建'+d.name}))return;
   }
  }
  const deficits={...R.priorities};
  // Cold weather changes household consumption, which is visible in the common stores.
  deficits.food+=Math.round(heat.demand*state.residents.length);
  if(state.priority)deficits[state.priority]*=2;
  const avoidDepleting=Object.keys(deficits).every(k=>state.resources[k]>=deficits[k]);
  const workshop=nearest(openSites(r,s=>s.kind==='workshop'&&active(s)&&!occupied.has(s.id)),r);
  if(workshop&&(r.preference==='study'||avoidDepleting)&&assign(r,'study',workshop,R.researchTime))return;
  const options=[];
  for(const s of openSites(r,s=>s.capacity&&s.stock>=1&&active(s)&&!occupied.has(s.id))){
   let available=s.kind==='tree'?['food','wood']:s.kind==='ore'?['stone']:['food'];
   for(const res of available){
    const need=(deficits[res]-state.resources[res])/deficits[res];
    const fit=r.preference===res ? .55 : 0;
    const order=state.priority===res ? .94 : 0;
    const interest=r.reaction?.kind==='gift'&&r.reaction.subject===s.id ? .56 : 0;
    const score=need*3+fit+order+interest-distance(r,s)*.061+random()*.15;
    options.push({s,res,score});
   }
  }
  options.sort((a,b)=>b.score-a.score);
  const best=options[0];
  if(best&&best.score>-.18&&assign(r,'gather',best.s,R.gatherTime,{resource:best.res,label:best.res==='wood'?'取木':best.res==='stone'?'采石':best.s.kind==='grazer'?'照料苔兽':'采收果实'}))return;
  if(random()<.5&&homes.length&&assign(r,'visit',nearest(homes,r),R.strollTime))return;
  randomWalk(r);
 }
 function removeSite(s){
  state.entities.splice(state.entities.indexOf(s),1);
  changedTerrain();
 }
 function completeJob(r,j,s){
  const bag=state.resources;
  switch(j.activity){
   case 'eat':{
    if(j.forage){if(!s||s.stock<1)break;s.stock--;}
    else{if(bag.food<1)break;bag.food--;}
    r.satiety=unit(r.satiety+R.mealGain);r.mood=unit(r.mood+.035);break;
   }
   case 'rest': case 'camp':r.energy=unit(r.energy+(j.activity==='camp'?R.wildRestGain:R.restGain));break;
   case 'warm':{
    const warmth=state.energy.warmth*siteExposure(s,r);
    if(warmth>.1){r.energy=unit(r.energy+.6*warmth);r.warmVisits++;state.energy.visits++;
     if(r.warmVisits===1)notice(r.name+'在碑脚烘暖了身体，起身去做自己的事。',r,6,r.id,'warm');}
    break;
   }
   case 'gather':{
    if(!s||!active(s)||s.stock<1)break;
    const bonus=j.resource==='food'&&s.kind!=='grazer'&&knows(state,'grafting');
    const amount=Math.min(s.stock,(j.resource==='wood'?2:3)+(bonus?1:0));
    s.stock-=amount;r.cargo={kind:j.resource,amount};if(j.filterFor)r.cargo.filterFor=j.filterFor;
    r.energy=unit(r.energy-.03);break;
   }
   case 'service':if(r.cargo?.kind==='stone'&&s?.kind==='monolith'&&s.filter<.85){
    installFilter(s,r.cargo.amount);r.cargo=null;notice(r.name+'把石料送到碑脚，换好了滤床。',s,5,r.id);
   }break;
   case 'deliver':if(r.cargo){bag[r.cargo.kind]+=r.cargo.amount;state.stats.harvested+=r.cargo.amount;r.cargo=null;}break;
   case 'study':if(s&&active(s))bag.knowledge+=knows(state,'guild')?2:1;break;
   case 'salvage':{
    if(!s)break;
    const d=KINDS[s.kind],factor=knows(state,'salvage')?2:1;
    bag.wood+=Math.max(1,Math.floor(d.wood*.7))*factor;bag.stone+=Math.max(1,Math.floor(d.stone*.7))*factor;
    state.stats.recycled++;removeSite(s);
    notice(r.name+'拆下'+d.name+'的旧料，送回了公仓。',s,7,r.id);
    if(knows(state,'quarry')&&siteFits('garden',s.x,s.z))makeSite('garden',s.x,s.z,{builder:r.name});
    break;
   }
   case 'repair':if(s&&active(s)&&bag.wood>=R.repairCost){bag.wood-=R.repairCost;s.age=0;state.stats.repairs++;notice(r.name+'翻修了'+KINDS[s.kind].name+'，旧址重新亮了起来。',s,7,r.id);}break;
   case 'build':{
    const d=KINDS[j.kind];if(bag.wood<d.wood||bag.stone<d.stone||state.entities.length>=R.maxSites||!siteFits(j.kind,j.spot.x,j.spot.z))break;
    bag.wood-=d.wood;bag.stone-=d.stone;
    const site=makeSite(j.kind,j.spot.x,j.spot.z,{builder:r.name});
    state.stats.built++;bag.knowledge++;relocate(r);notice(r.name+'用公仓的木石搭起了'+d.name+'。',site,8,r.id);break;
   }
   case 'visit':{
    const peers=state.residents.filter(p=>p!==r&&distance(p,r)<4);
    for(const p of peers)p.mood=unit(p.mood+.025);
    if(peers.length){r.mood=unit(r.mood+.05);if(random()<.22)notice(r.name+'在屋前遇见了'+peers[0].name+'。',r,3,r.id);}
    break;
   }
  }
  if(j.exit)r.exit=j.exit;
  r.acted++;idle(r);
 }
 function strongestCause(hunger,cold,pollution){
  if(hunger>=cold&&hunger>=pollution)return 'hunger';
  return cold>=pollution?'cold':'pollution';
 }
 function tendHealth(r,cold,ash,room,dt){
  // Settled ash stays on the land. A working, unfiltered source also adds fresh smoke
  // where this individual is actually breathing; a roof reduces airborne exposure.
  let smoke=0;
  if(state.energy.running)for(const site of beacons){
   smoke=Math.max(smoke,siteExposure(site,r)*(site.filter>0?.14:1));
  }
  const air=(.76*ash+.24*smoke)*(room?.86:1);
  const hunger=.014*unit((.26-r.satiety)/.26);
  const freezing=.015*unit((cold-.42)/.55);
  const inhalation=.019*unit((air-.54)/.43)*(.53+.75*(1-r.satiety));
  const injury=hunger+freezing+inhalation;
  const care=.008*unit((r.satiety-.20)/.30)*unit((.64-cold)/.34)*unit((.87-air)/.24)*(room?1:.72);
  const before=r.health;
  r.health=unit(before+(care-(r.ailing?injury:0))*dt);
  if(r.health<before){
   const loss=(before-r.health)/injury;
   r.harm.hunger+=loss*hunger;r.harm.cold+=loss*freezing;r.harm.pollution+=loss*inhalation;
   r.threat=strongestCause(hunger,freezing,inhalation);
   if(before>.30&&r.health<=.30)notice(r.name+'的生命垂危，'+DEATH_CAUSES[r.threat]+'还在伤害它。',r,8,r.id,'critical');
  }else{
   if(r.health>before){
    const remaining=(1-r.health)/(1-before);
    r.harm.hunger*=remaining;r.harm.cold*=remaining;r.harm.pollution*=remaining;
   }
   r.threat=null;
  }
  r.recovering=r.health>before;
 }
 function actResident(r,dt,calendarDt){
  const room=state.entities.some(s=>s.kind==='home'&&active(s)&&Math.abs(r.x-s.x)<KINDS.home.width/2&&
   Math.abs(r.z-s.z)<KINDS.home.depth/2-.55);
  const energy=state.energy,exposure=beaconExposure(state,r,beacons);
  const cold=Math.max(0,energy.demand-1.55*energy.warmth*exposure-(room?.72:0));
  r.satiety=unit(r.satiety-R.foodNeed*(1+cold*.48)*calendarDt);
  r.energy=unit(r.energy-R.energyUse*(1+cold*1.85)*calendarDt);
  const ash=energy.pollution*(.65+.35*exposure);
  const ashStrain=.0075*Math.max(0,ash-.48)*(.53+.75*(1-r.satiety));
  const harm=ashStrain+.011*Math.max(0,cold-.47)+.011*Math.max(0,.24-r.satiety);
  const recovery=(ash<.56&&cold<.50&&r.satiety>.28?.001:0)+(room&&r.satiety>.35?.0015:0);
  const oldStrain=r.strain;
  r.strain=unit(r.strain+(harm-recovery)*calendarDt);
  if(!r.ailing&&r.strain>=R.illStrain){
   r.ailing=true;idle(r);notice(r.name+'撑不住了，放下手里的工作去休养。',r,6,r.id);
  }
  if(r.ailing||r.health<1)tendHealth(r,cold,ash,room,calendarDt);
  if(r.health<=0)return;
  if(r.ailing&&r.health===1&&r.strain<oldStrain)r.recovering=true;
  if(r.ailing&&r.strain<=R.recoveredStrain&&r.health>=.7){
   r.ailing=false;r.recovering=false;r.threat=null;
   notice(r.name+'缓过了劲，又能出门做事了。',r,6,r.id,'recovery');
  }else if(!r.ailing&&r.health===1)r.recovering=false;
  // Resident-seconds with substantial unmet heat, not machine operating time.
  if(cold>.56)energy.coldSeconds+=calendarDt;
  const comfort=r.satiety<.2||r.energy<.15 ? .22 : R.moodBase;
  r.mood=unit(r.mood+(comfort-r.mood)*dt*.012);
  if(r.reaction&&r.reaction.until<=now())r.reaction=null;
  let pace=(r.cargo?R.carrySpeed:R.walkSpeed)*r.pace;
  if(r.exit?.length){
   const leaving=advance(r,r.exit[0],pace,dt);
   if(leaving==='walking'){r.steps+=dt;return;}
   if(leaving==='arrived')r.exit.shift();else r.exit=[];
   routes.delete(r.id);return;
  }
  if(r.job&&!r.cargo&&!['deliver','eat','rest','camp','warm'].includes(r.activity)&&
   (r.satiety<R.urgentSatiety&&state.resources.food>0||r.energy<R.urgentEnergy))idle(r);
  if(!r.job)chooseJob(r);
  const j=r.job;if(!j)return;
  const s=j.siteId?siteById(j.siteId):null;
  if(j.siteId&&(!s||!active(s)&&j.activity!=='salvage')){idle(r);return;}
  if(s&&s.kind==='grazer'&&distance(j.dest,s)>s.radius+2){
   const dest=access(r,s);if(dest)j.dest=dest;
  }
  const next=j.via?.length?j.via[0]:j.dest;
  if(!r.cargo&&['wander','visit'].includes(j.activity))pace*=.82;
  const movementResult=advance(r,next,pace,dt);
  if(movementResult==='blocked'){
   if(j.toDepot)temporaryAvoid.set(r.id+'/commons',now()+8);
   if(s)temporaryAvoid.set(r.id+'/'+s.id,now()+8);
   idle(r);randomWalk(r);return;
  }
  if(movementResult==='walking'){r.steps+=dt;return;}
  if(j.via?.length){j.via.shift();routes.delete(r.id);return;}
  const encouraged=now()<r.encouragedUntil&&!['eat','rest','camp','warm'].includes(j.activity);
  j.remaining-=dt*(encouraged?1.5:1);
  if(j.remaining<=0)completeJob(r,j,s);
 }
 function updateEntities(dt,calendarDt){
  for(const e of state.entities){
   const wasActive=active(e);e.age+=calendarDt;
   if(wasActive&&!active(e))notice(KINDS[e.kind].name+'到了使用年限，居民可以回收旧料。',e,6,e.id);
   if(!active(e))continue;
   if(e.capacity&&e.stock<e.capacity){
    let rate=cropRegrowthFactor(state,e,beacons)/KINDS[e.kind].recover;
    // Trees and food gardens on neighbouring plots share pollinators.
    if((e.kind==='tree'||e.kind==='garden')&&state.entities.some(other=>other!==e&&
      (other.kind==='tree'||other.kind==='garden')&&active(other)&&distance(e,other)<R.pollinationRadius)){
     const ash=state.energy.pollution*(BACKGROUND_FALLOUT+(1-BACKGROUND_FALLOUT)*beaconExposure(state,e,beacons));
     rate*=1+(R.pollinationBonus-1)*(1-ash);
    }
    if((e.kind==='garden'||e.kind==='tree')&&knows(state,'grafting'))rate*=1.55;
    if(e.kind==='grazer'&&knows(state,'husbandry')&&state.residents.some(r=>distance(r,e)<R.noticeRadius))rate*=2.6;
    e.regrowth+=calendarDt*rate;
    while(e.regrowth>=1&&e.stock<e.capacity){e.stock++;e.regrowth--;}
   }
   if(e.kind==='grazer'){
    const angle=e.age*.10+e.originX;
    // A sustained low voice draws foraging animals toward the world-ball.
    // Their feeding stock travels with them, so lure location changes walking distances.
    const tone=state.signal;
    const follows=tone.level>R.hummingVolume&&tone.level<R.scareVolume&&tone.low>tone.high;
    const center=follows?state.ball:{x:e.originX,z:e.originZ};
    const tx=center.x+Math.cos(angle)*1.7,tz=center.z+Math.sin(angle)*1.3;
    const dx=tx-e.x,dz=tz-e.z,len=Math.hypot(dx,dz);
    if(len>.03){const scale=Math.min(1,dt*.66/len),x=e.x+dx*scale,z=e.z+dz*scale;if(walkable(x,z,e.radius)){e.x=x;e.z=z;e.heading=Math.atan2(dx,dz);}}
   }
  }
 }
 function updateBall(dt){
  const b=state.ball,people=state.residents;
  if(!people.length){b.mood=0;b.energy=0;return;}
  b.mood=people.reduce((s,r)=>s+r.mood,0)/people.length;
  b.energy=people.reduce((s,r)=>s+r.energy,0)/people.length;
  if(b.possessed>0){
   relocate(b,R.visitorRadius);
   const input=Math.hypot(movement.x,movement.z);
   const speed=input?Math.min(R.ballSpeed,(strideSpeeds.get(b)||0)+R.ballAcceleration*dt):0;
   strideSpeeds.set(b,speed);
   const x=b.x+movement.x*speed*dt,z=b.z+movement.z*speed*dt;
   if(walkable(x,b.z,R.visitorRadius))b.x=x;
   if(walkable(b.x,z,R.visitorRadius))b.z=z;
  }else if(b.cargo){
   if(reachable(COMMONS)){unloadBall();return;}
   b.id='world-ball';
   const dest=walkable(COMMONS.x,COMMONS.z,R.visitorRadius)?COMMONS:access(b,COMMONS);
   if(dest)advance(b,dest,.95,dt);
  }else{
   const target=people[Math.floor(now()/22)%people.length];
   if(distance(b,target)>2.2){
    b.id='world-ball';const pt=access(b,{...target,radius:.5});
    if(pt)advance(b,pt,1.05,dt);
   }else strideSpeeds.delete(b);
  }
 }
 function welcomeTravelers(){
  if(!state.residents.length||state.resources.food<(state.residents.length+TRAVELERS.length)*2)return;
  // An empty bed after a death does not mean that a settlement can host another family.
  if(state.energy.pollution>.68||state.residents.filter(p=>!p.ailing).length<state.residents.length/2)return;
  const isTraveler=p=>TRAVELERS.some(([name])=>name===p.name);
  if(state.residents.some(isTraveler)||state.deceased.some(isTraveler))return;
  const homes=state.entities.filter(s=>s.kind==='home'&&active(s));
  if(homes.length*R.homeCapacity-state.residents.length<TRAVELERS.length)return;
  const entries=[{x:BOUNDS.maxX-1,z:0},{x:BOUNDS.minX+1,z:0}];
  for(const entry of entries){
   if(!walkable(entry.x,entry.z))continue;
   let rooms=0,host=null;
   for(const home of homes){
    const beds=availableBeds(home);
    if(!beds.length||!pathfind(entry,doorstep(home),RESIDENT_RADIUS).length)continue;
    rooms+=beds.length;if(beds.length>=TRAVELERS.length)host=home;
   }
   if(!host||rooms-state.residents.length<TRAVELERS.length)continue;
   const newFamily=TRAVELERS.map((spec,i)=>{
    const pos={x:entry.x,z:entry.z+(i-1)*.68};
    const r=addResident(spec,walkable(pos.x,pos.z)?pos:entry);
    assign(r,'visit',host,R.strollTime,{label:'去新家认门'});return r;
   });
   notice(newFamily.map(r=>r.name).join('、')+'见公仓有余粮、新屋有空床，从聚落边沿一起走了进来。',entry,8,newFamily[0].id);
   return;
  }
 }
 function updateHeat(dt){
  const e=state.energy,phase=CHAPTERS[state.stage],start=state.stage?CHAPTERS[state.stage-1].due:0;
  const seasonalCold=phase.cold+(phase.nextCold-phase.cold)*unit((state.elapsed-start)/(phase.due-start));
  const night=(1+Math.cos(TAU*state.elapsed/CALENDAR_DAY))/2;
  e.demand=unit(seasonalCold+night*.25*(.3+.7*seasonalCold));
  if(!beacons.length)e.running=false;
  else if(e.mode==='auto'){
   if(e.warmth>.93||e.demand<.24)e.running=false;
   else if(e.warmth<.62&&e.demand>=.24&&state.residents.some(p=>p.energy<.78&&beaconExposure(state,p,beacons)>.22))e.running=true;
  }else e.running=e.mode==='on';
  if(e.running)e.runSeconds+=dt;
  e.warmth=unit(e.warmth+(e.running?(1-e.warmth)*.047:-(.008+e.demand*.009))*dt);
  const load=.0012+.00125*e.demand;
  const exhaust=e.running?dt*load*(1+.42*(beacons.length-1)):0;
  let captured=0;
  if(exhaust>0){
   const perFilter=exhaust*.86/beacons.length;
   for(const site of beacons){const held=Math.min(site.filter,perFilter);site.filter-=held;captured+=held;}
   updateFilterReading();
  }
  e.pollution=unit(e.pollution+exhaust-captured-.00024*dt);
 }
 function updateFilterReading(){
  state.energy.filter=beacons.length?beacons.reduce((sum,site)=>sum+site.filter,0)/beacons.length:0;
 }
 function installFilter(site,amount){
  state.energy.cleaned+=amount;site.filter=unit(site.filter+.15*amount);updateFilterReading();
 }
 function recordSeason(due=state.goal.due){
  const e=state.energy,g=state.goal;
  state.chapters.push({id:g.id,title:g.title,due,visits:e.visits-g.initialVisits,
   coldSeconds:Math.round(e.coldSeconds-g.initialCold),pollution:e.pollution});
 }
 function finishGame(){
  if(state.ended)return;
  state.ended=true;state.ball.possessed=0;movement={x:0,z:0};
  const everyone=[...state.residents,...state.deceased],e=state.energy;
  const visitor=everyone.reduce((best,p)=>(p.warmVisits||0)>(best?.warmVisits||0)?p:best,null);
  const visit=visitor?visitor.name+'到碑旁取暖 '+visitor.warmVisits+' 次。':'这一个冬天，没有居民在碑脚完成取暖。';
  const soil=state.entities.filter(s=>['tree','garden'].includes(s.kind)&&active(s)).sort((a,b)=>beaconExposure(state,b,beacons)-beaconExposure(state,a,beacons))[0];
  const crop=soil?(beacons.length?'碑边的':'地里的')+KINDS[soil.kind].name+'目前以通常 '+Math.round(cropRegrowthFactor(state,soil,beacons)*100)+'% 的速度再生。':'地上已没有能继续收成的果树或菜圃。';
  const averageCold=e.coldSeconds/everyone.length;
  const lastDeath=state.deceased.at(-1);
  if(!state.residents.length){
   if(state.chapters.at(-1)?.id!==state.goal.id)recordSeason(state.elapsed);
   state.ball.mood=0;state.ball.energy=0;
   state.ending={id:'extinction',title:'最后的居民离世',description:lastDeath.name+'因'+DEATH_CAUSES[lastDeath.cause]+'离世。聚落中已经没有居民。'};
  }else if(e.pollution>.68)state.ending={id:'dependence',title:'碑脚的灰',description:'这十天，巨碑累计运转约 '+gameHours(e.runSeconds)+' 个游戏小时。'+crop};
  else if(averageCold>235)state.ending={id:'longNight',title:'回家取暖的路',description:'在房间和碑的余温之外，每位居民平均经历了约 '+gameHours(averageCold)+' 个游戏小时的严寒。'+visit};
  else state.ending={id:'grove',title:'冬末的生活',description:visit+crop};
  state.summary='居民到碑旁取暖 '+e.visits+' 次，自行营造 '+state.stats.built+' 处、拆解 '+state.stats.recycled+' 处，公仓共收到 '+state.stats.harvested+' 份物资。';
  if(state.stats.welcomed||state.stats.withdrew)state.summary+=' 抚摸时，居民有 '+state.stats.welcomed+' 次靠近、'+state.stats.withdrew+' 次缩开。';
  const resting=state.residents.filter(r=>r.ailing).map(r=>r.name);
  if(resting.length)state.summary+=' '+resting.join('、')+'仍在休养。';
  if(state.residents.length)state.summary+=' '+state.residents.length+' 位居民活到冬末。';
  if(state.deceased.length)state.summary+=' '+state.deceased.map(p=>p.name).join('、')+'在这个冬天离世。';
  const focus=state.residents.length?beacons[0]||COMMONS:lastDeath;
  notice(state.ending.title+'。'+state.ending.description,focus,10);
 }

 function inspectDrop(action){
  const {x,z,shape}=action;
  if(!finite(x)||!finite(z)||!Object.hasOwn(SHAPES,shape))return bad('请在石界以内选择投放位置。');
  if(state.entities.length>=R.maxSites)return bad('聚落已满，等待居民拆解旧址。');
  const hex=/^#[0-9a-f]{6}$/i.test(action.color)?parseInt(action.color.slice(1),16):null;
  const channel=hex===null?0:((hex>>16)>(hex&255)+40?1:((hex&255)>((hex>>8)&255)+30?2:0));
  const soil=Math.floor((x-BOUNDS.minX)/7)+Math.floor((z-BOUNDS.minZ)/6);
  const choices=SHAPES[shape],kind=choices[(Math.abs(soil)+channel)%choices.length];
  if(!siteFits(kind,x,z))return bad('这里空间不足。请在石界以内留出能容下设施和入口的空地。');
  return {ok:true,kind};
 }
 function drop(action){
  const check=inspectDrop(action);
  if(!check.ok)return check;
  const {kind}=check,{x,z,shape}=action;
  const spawned=makeSite(kind,x,z);
  const discovery=shape+'/'+kind;
  state.discoveries??=[];
  if(!state.discoveries.includes(discovery)){state.discoveries.push(discovery);state.resources.knowledge++;}
  notice('桌面的物件化成了'+KINDS[kind].name+'。',spawned,9,spawned.id);
  react('gift',spawned,{subject:spawned.id});
  return {...good('生成了'+KINDS[kind].name),id:spawned.id,kind};
 }
 function reachable(point){
  const b=state.ball;
  return distance(b,point)<=HAND_REACH&&walkable(b.x,b.z,HAND_RADIUS)&&segmentClear(b,point,HAND_RADIUS,HAND_RADIUS);
 }
 function unloadBall(){
  const b=state.ball,parcel=b.cargo;
  state.resources[parcel.kind]+=parcel.amount;state.stats.harvested+=parcel.amount;b.cargo=null;
  const message='世界球把 '+parcel.amount+' 份'+RESOURCE_NAMES[parcel.kind]+'送进了公仓。';
  b.lastAction={kind:'unload',targetId:'commons',x:COMMONS.x,z:COMMONS.z,time:now(),resource:parcel.kind};
  routes.delete('world-ball');strideSpeeds.delete(b);notice(message,COMMONS,5);
  return good(message);
 }
 function ballInteractions(){
  const ball=state.ball,choices=[];
  if(state.ended||ball.possessed<=0)return choices;
  function offer(kind,targetId,label,point){
   choices.push({kind,targetId,label,x:point.x,z:point.z});
  }
  if(ball.cargo&&reachable(COMMONS))offer('unload','commons','把'+ball.cargo.amount+'份'+RESOURCE_NAMES[ball.cargo.kind]+'送入公仓',COMMONS);
  for(const resident of state.residents){
   if(!reachable(resident))continue;
   if(ball.cargo?.kind==='food'&&resident.ailing&&resident.satiety<R.foodFloor){
    offer('feedResident',resident.id,'分一份食物给'+resident.name,resident);
   }
   if(!(resident.encouragedUntil>now()))offer('encourage',resident.id,'给'+resident.name+'打气',resident);
  }
  for(const site of state.entities){
   if(!active(site))continue;
   if(ball.cargo){
    if(site.kind==='monolith'&&ball.cargo.kind==='stone'&&site.filter<.85){
     const port={x:site.x,z:site.z+site.radius+.22};
     if(reachable(port))offer('serviceFilter',site.id,'用石材更换碑底的滤料',port);
    }
    if(site.kind==='workshop'&&ball.cargo.kind!=='food'){
     const bench={x:site.x-.31,z:site.z-.39};
     if(reachable(bench))offer('craft',site.id,'用手中'+RESOURCE_NAMES[ball.cargo.kind]+'制样 · 知识 +1',bench);
    }
    continue;
   }
   if(site.stock<1)continue;
   const span=distance(ball,site),def=KINDS[site.kind];
   if(span>site.radius+HAND_REACH+HAND_RADIUS*2)continue;
   let point;
   if(site.kind==='garden'){
    // The planted beds are reached from the central aisle or its front entrance.
    point={x:site.x-.22,z:clamp(ball.z,site.z+.3,site.z+def.depth/2-.25)};
   }else if(['tree','ore','grazer'].includes(site.kind)){
    const rim=Math.min(site.radius+HAND_RADIUS*1.5,span)/Math.max(.00001,span);
    point={x:site.x+(ball.x-site.x)*rim,z:site.z+(ball.z-site.z)*rim};
   }else continue;
   if(!reachable(point))continue;
   if(site.kind==='ore')offer('gatherStone',site.id,'从矿脊拾取石材',point);
   else if(site.kind==='tree'){
    offer('gatherWood',site.id,'从果树拾取木料',point);
    offer('gatherFood',site.id,'从果树采摘果实',point);
   }else offer('gatherFood',site.id,site.kind==='grazer'?'照料苔兽，收取菌籽':'从菜圃采收食物',point);
  }
  const rank=c=>c.kind==='feedResident'?0:c.kind==='unload'?1:c.kind==='encourage'?3:2;
  const wanted=state.priority;
  return choices.sort((a,b)=>rank(a)-rank(b)||distance(ball,a)-distance(ball,b)||
   Number(PICKUP[b.kind]===wanted)-Number(PICKUP[a.kind]===wanted));
 }
 function interact(action){
  const b=state.ball;
  if(b.possessed<=0)return bad('先点击「操控世界球」，再靠近想帮忙的地方。');
  const choices=ballInteractions();
  const target=choices.find(c=>(action.kind===undefined||c.kind===action.kind)&&
   (action.targetId===undefined||c.targetId===action.targetId));
  if(!target){
   if(action.targetId!==undefined)return bad('已经够不到这个目标，或这件事已经做完了。');
   return bad(b.cargo?'在岛中央的公仓旁可以卸货。':'走近居民、果树、菜圃、矿脊或苔兽，就能出手帮忙。');
  }
  const {kind,targetId,x,z}=target;
  if(kind==='unload')return unloadBall();
  let message,resource=null;
  if(kind==='feedResident'){
   const r=state.residents.find(p=>p.id===targetId);
   resource='food';r.satiety=unit(r.satiety+R.mealGain);
   if(--b.cargo.amount===0)b.cargo=null;
   message=r.name+'吃下世界球送来的一份食物。';notice(message,r,5,r.id);
  }else if(kind==='encourage'){
   const resident=state.residents.find(r=>r.id===targetId);
   resident.reaction={kind:'pet',x:b.x,z:b.z,subject:'world-ball',started:now(),until:now()+R.reactionSpan};
   resident.attendedAt=now();
   resident.encouragedUntil=now()+R.encouragementTime;
   resident.mood=unit(resident.mood+R.maxPetMood);
   message=resident.name+'收到鼓励，接下来 '+R.encouragementTime+' 秒做事更有劲。';
   notice(message,resident,4,resident.id);
  }else if(kind==='serviceFilter'){
   resource='stone';
   const amount=b.cargo.amount;
   b.cargo=null;installFilter(siteById(targetId),amount);
   message='世界球用 '+amount+' 份石材装好滤床，再开机时会截住一部分排灰。';
   notice(message,target,6,targetId);
  }else if(kind==='craft'){
   resource=b.cargo.kind;
   message='世界球在工坊将 '+b.cargo.amount+' 份'+RESOURCE_NAMES[resource]+'制成样本，聚落获得 1 份知识。';
   b.cargo=null;state.resources.knowledge++;
   notice(message,target,5,targetId);
  }else{
   const site=siteById(targetId);resource=PICKUP[kind];
   const amount=Math.min(2,site.stock);
   site.stock-=amount;b.cargo={kind:resource,amount};
   message='从'+KINDS[site.kind].name+'取到 '+amount+' 份'+RESOURCE_NAMES[resource]+'，带回岛中央的公仓即可入库。';
   notice(message,site,4,site.id);
  }
  b.lastAction={kind,targetId,x,z,time:now(),resource};
  return good(message);
 }
 function command(action={}){
  if(state.ended)return bad('这一轮已结束。再放下一件物品就能开始新一轮。');
  if(action.type==='sound'){
   for(const k of ['low','mid','high','level'])state.signal[k]=unit(finite(action[k])?action[k]:0);
   if(!state.ended&&state.signal.level>R.scareVolume&&state.lifeElapsed>=state.soundAfter){
    state.soundAfter=state.lifeElapsed+R.soundCooldown;
    const heard=react('sound',state.ball),r=heard[0]||nearest(state.residents,state.ball);
    r.mood=unit(r.mood-.055);
    notice(r.name+'被一声响动惊得抬起了头。',r,5,r.id);
   }
   return good();
  }
  switch(action.type){
   case 'drop':return drop(action);
   case 'interact':return interact(action);
   case 'possess':{
    if(state.ball.possessed>0)return bad('你已经在操控世界球了。');
    state.ball.possessed=R.possessTime;movement={x:0,z:0};strideSpeeds.delete(state.ball);routes.delete('world-ball');
    notice('世界球停下脚步，等待来访者带路。',state.ball,4);
    return good('你正在操控世界球');
   }
   case 'move':{
    if(state.ball.possessed<=0)return bad('请先点击「操控世界球」。');
    const dx=finite(action.dx)?action.dx:0,dz=finite(action.dz)?action.dz:0;
    const length=Math.max(1,Math.hypot(dx,dz));movement={x:dx/length,z:dz/length};
    if(finite(action.heading))state.ball.heading=action.heading;
    return good();
   }
   case 'release':state.ball.possessed=0;movement={x:0,z:0};strideSpeeds.delete(state.ball);
    return good(state.ball.cargo?'世界球接过物资，自己走回公仓。':'世界球已恢复自主活动');
   case 'pet':{
    if(state.lifeElapsed<state.petAfter)return bad('等世界球的呼吸平静再抚摸。');
    state.petAfter=state.lifeElapsed+R.petInterval;
    state.ball.touchedAt=now();
    const nearby=state.residents.filter(r=>distance(r,state.ball)<R.noticeRadius);
    const welcomed=[],withdrawn=[];
    for(const r of nearby){
     const needsQuiet=['rest','camp'].includes(r.activity)||r.energy<.22||r.satiety<.2||r.mood<.28;
     r.reaction={kind:needsQuiet?'withdraw':'pet',subject:'world-ball',x:state.ball.x,z:state.ball.z,
      started:now(),until:now()+R.reactionSpan};r.attendedAt=now();
     r.mood=unit(r.mood+(needsQuiet?-.035:R.maxPetMood));
     if(needsQuiet)withdrawn.push(r.name);
     else{welcomed.push(r.name);r.encouragedUntil=now()+R.encouragementTime;}
    }
    state.stats.welcomed+=welcomed.length;state.stats.withdrew+=withdrawn.length;
    const reply=[welcomed.length?welcomed.join('、')+'向世界球靠了靠':'',
     withdrawn.length?withdrawn.join('、')+'缩了缩身子，想安静一会儿':''].filter(Boolean).join('。')||'世界球轻轻晃了晃，身边没有居民';
    notice(reply+'。',state.ball,6);return good(reply+'。');
   }
   case 'power':{
    if(!['auto','on','off'].includes(action.mode))return bad('没有这种供能方式。');
    const e=state.energy;if(e.mode===action.mode)return good('供能方式保持原状。');
    e.mode=action.mode;updateHeat(0);
    const message={auto:'居民重新接手巨碑，会按附近同伴的需要启停。',on:'巨碑保持供能，碑边开始蓄热和落灰。',off:'巨碑停止供能，碑脚会慢慢散热。'}[e.mode];
    const source=beacons[0]||COMMONS;notice(message,source,6,source.id);return good(message);
   }
   case 'research':{
    const tech=TECH.find(t=>t.id===action.id);
    if(!tech)return bad('没有这项技术。');
    if(knows(state,tech.id))return bad('已掌握这项技术。');
    if(!tech.requires.every(id=>knows(state,id)))return bad('请先研习前置技术。');
    if(state.resources.knowledge<tech.cost)return bad('积累更多心得后可研习。');
    state.resources.knowledge-=tech.cost;state.tech.push(tech.id);
    notice('居民掌握了'+tech.name+'。',state.entities.find(e=>e.kind==='workshop')||COMMONS,7);
    return good('已掌握'+tech.name);
   }
   case 'priority':{
    const resource=action.resource;
    if(resource!==null&&!Object.hasOwn(R.priorities,resource))return bad('没有这种生产物资。');
    if(state.priority===resource)return good('分工已经生效。');
    state.priority=resource;
    for(const r of state.residents)shiftWork(r);
    const text=resource?'居民会优先采集'+RESOURCE_NAMES[resource]+'。':'居民恢复自主分工。';
    notice(text,COMMONS,3);return good(text);
   }
   default:return bad('未识别的操作。');
  }
 }
 function tick(actionDt,calendarDt){
  recordPose(state.ball);
  for(const p of state.residents)recordPose(p);
  for(const site of state.entities)if(site.kind==='grazer')recordPose(site);
  updateHeat(calendarDt);updateEntities(actionDt,calendarDt);
  if(Math.floor((state.elapsed+1e-8)/10)>Math.floor((state.elapsed-calendarDt+1e-8)/10))welcomeTravelers();
  for(let i=0;i<state.residents.length;){
   const r=state.residents[i];
   actResident(r,actionDt,calendarDt);
   if(r.health>0){i++;continue;}
   const cause=strongestCause(r.harm.hunger,r.harm.cold,r.harm.pollution);
   state.deceased.push({id:r.id,name:r.name,x:r.x,z:r.z,time:state.elapsed,cause,
    warmVisits:r.warmVisits,cargo:r.cargo?{...r.cargo}:null});
   state.residents.splice(i,1);routes.delete(r.id);strideSpeeds.delete(r);
   notice(r.name+'因'+DEATH_CAUSES[cause]+'离世。',r,9,r.id,'death');
  }
  updateBall(actionDt);
  if(!state.residents.length)finishGame();
 }
 const tickTime=value=>Math.round(value*1e9)/1e9;
 // A single argument directly steps the original settlement simulation.
 // The exhibition supplies integrated calendar time and the matching real duration.
 function step(calendarSeconds,realSeconds){
  const actionPerCalendar=realSeconds===undefined?1:STORY_MINUTES_PER_SECOND;
  if(realSeconds===undefined)realSeconds=calendarSeconds;
  if(!finite(calendarSeconds)||!finite(realSeconds)||calendarSeconds<=0||realSeconds<=0||state.ended)return;
  const realPerCalendar=realSeconds/calendarSeconds,end=Math.min(ROUND_SECONDS,state.elapsed+calendarSeconds);
  while(state.elapsed<end&&!state.ended){
   const start=state.elapsed,actionStart=state.actionElapsed,b=state.ball;
   const releaseAt=b.possessed>0?start+b.possessed/realPerCalendar:Infinity;
   const boundary=Math.min(end,state.goal.due,releaseAt);
   const realSpan=(boundary-start)*realPerCalendar,actionEnd=actionStart+(boundary-start)*actionPerCalendar;
   let date=start-state.calendarCarry,action=actionStart-state.actionCarry;
   while(action+R.tick<=actionEnd+1e-9){
    action=tickTime(action+R.tick);
    const next=tickTime(Math.min(boundary,start+(action-actionStart)/actionPerCalendar));
    state.elapsed=next;state.actionElapsed=action;
    tick(R.tick,tickTime(next-date));
    if(state.ended){
     state.lifeElapsed+=Math.max(0,next-start)*realPerCalendar;
     state.actionCarry=state.calendarCarry=0;
     return;
    }
    date=next;
   }
   state.elapsed=boundary;state.actionElapsed=actionEnd;state.lifeElapsed+=realSpan;
   state.actionCarry=Math.max(0,actionEnd-action);state.calendarCarry=Math.max(0,boundary-date);
   const release=b.possessed>0&&b.possessed-realSpan<1e-9;
   if(boundary===state.goal.due||release){
    if(state.actionCarry>1e-8)tick(state.actionCarry,state.calendarCarry);
    state.actionCarry=state.calendarCarry=0;
    if(state.ended)return;
   }
   if(release){
    b.possessed=0;movement={x:0,z:0};strideSpeeds.delete(b);
    notice(b.cargo?'世界球抱稳物资，开始向公仓走去。':'世界球重新随居民的气息移动。',b,3);
   }else if(b.possessed>0)b.possessed-=realSpan;
   if(boundary===state.goal.due){
    recordSeason();
    if(state.stage===CHAPTERS.length-1)finishGame();
    else{state.stage++;newGoal();notice(state.goal.title+'。'+state.goal.description,beacons[0]||COMMONS,6);}
   }
  }
 }

 return {state,step,command,ballInteractions,inspectDrop,setSilhouettes,restored:Boolean(restored)};
}
