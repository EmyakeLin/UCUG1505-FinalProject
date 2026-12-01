import * as T from 'three';
import {createInputArt} from 'installation-art';
import {TERRAIN_LAYERS} from 'diorama';
import {BODY_RADIUS,BOUNDS,beaconExposure,furniturePassage,KINDS,MODEL_SCALE} from 'colony';

const CAMERA = {far:270, chaseDistance:4.65, chaseHeight:2.05, eye:BODY_RADIUS.ball*1.10, field:54,
  directorFrameRatio:.38, hold:3.4, interruptAfter:.72, maxHold:6.8, eventAge:6, dpi:1.5};
// Openings of the centered ball_home model, in the same units as the camera.
const HOME={beam:2.02*MODEL_SCALE,eaveWidth:4.54*MODEL_SCALE,eaveFront:3.77*MODEL_SCALE,
  insideWidth:4.03*MODEL_SCALE,insideBack:-4.86*MODEL_SCALE,insideFront:3.22*MODEL_SCALE};
const DISPLAY_TITLE='小球世界 · 世界展映';
const DISPLAY_CSS=`*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#092e32}
  #world-film{display:block;position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  #print{position:absolute;inset:0 auto 25% 0;width:25%;display:grid;grid-template-rows:repeat(3,minmax(0,1fr));pointer-events:none}
  #print canvas{display:block;width:100%;height:100%;min-height:0;min-width:0}`;
const tmp=new T.Vector3(), desired=new T.Vector3();
function renderer(canvas){
  const engine=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  engine.outputColorSpace=T.SRGBColorSpace;engine.toneMapping=T.ACESFilmicToneMapping;engine.toneMappingExposure=1.14;
  return engine;
}
function resize(engine,w,h,win){
  const pixelRatio=Math.min(CAMERA.dpi,win.devicePixelRatio||1);
  if(engine.getPixelRatio()!==pixelRatio)engine.setPixelRatio(pixelRatio);
  engine.getSize(tmp);
  if(tmp.x!==w||tmp.y!==h)engine.setSize(w,h,false);
}
function perspective(fov){return new T.PerspectiveCamera(fov,1,.09,CAMERA.far);}
function aspect(cam,w,h){
  if(cam.aspect!==w/h){cam.aspect=w/h;cam.updateProjectionMatrix();}
}
// Sweep from eye level along the camera arm. Stay under the home's entrance
// beam whenever the sightline crosses its interior, including on the way out.
function clearDistance(state,anchor,dx,dz,maxDistance,rise){
  let distance=maxDistance;
  for(const e of state.entities){
    if(!['home','workshop','tree','monolith'].includes(e.kind) || (e.life>0&&e.age>=e.life))continue;
    const x=e.x-anchor.x,z=e.z-anchor.z,along=x*dx+z*dz,across=x*dz-z*dx;
    const shape=KINDS[e.kind],padding=.10;
    const r=(shape.width?Math.hypot(shape.width,shape.depth)/2:e.radius)+padding;
    if(Math.abs(across)>=r)continue;
    const half=Math.sqrt(r*r-across*across),near=Math.max(0,along-half),far=Math.min(distance,along+half);
    if(far<near)continue;
    for(let t=near;t<=far;t+=.12){
      const px=anchor.x+t*dx,pz=anchor.z+t*dz;
      if(shape.width&&(Math.abs(px-e.x)>shape.width/2+padding||Math.abs(pz-e.z)>shape.depth/2+padding))continue;
      const height=anchor.y+CAMERA.eye+rise*t/maxDistance;
      const aboveDoor=e.kind==='home'&&height+padding>=HOME.beam&&
        Math.abs(px-e.x)<HOME.eaveWidth+padding&&pz-e.z<HOME.eaveFront+padding;
      if(aboveDoor||!furniturePassage(e,px,pz,padding)){
        distance=Math.min(distance,Math.max(.23,t-.12));break;
      }
    }
  }
  return distance;
}

export function createExplorer(host,world){
  const canvas=document.createElement('canvas');canvas.setAttribute('aria-label','世界球探索视野');
  host.prepend(canvas);
  Object.assign(canvas.style,{width:'100%',height:'100%',position:'absolute',inset:'0',display:'block'});
  const engine=renderer(canvas),camera=perspective(CAMERA.field),aim=new T.Vector3();
  camera.layers.enable(TERRAIN_LAYERS.exploration);
  let view={firstPerson:false,yaw:0,pitch:.18},idleYaw=0,arm=CAMERA.chaseDistance;
  function draw(state,dt){
    const {clientWidth:w,clientHeight:h}=host;if(!w||!h)return;
    resize(engine,w,h,window);aspect(camera,w,h);
    const b=world.orb.position,held=state.ball.possessed>0;
    if(held)idleYaw=view.yaw;
    else idleYaw+=Math.atan2(Math.sin(state.ball.heading-idleYaw),Math.cos(state.ball.heading-idleYaw))*(1-Math.exp(-dt*2));
    const yaw=held?view.yaw:idleYaw, sx=Math.sin(yaw),sz=Math.cos(yaw);
    if(view.firstPerson){
      camera.position.set(b.x,b.y+CAMERA.eye,b.z);
      camera.lookAt(b.x+sx*Math.cos(view.pitch),b.y+CAMERA.eye+Math.sin(view.pitch),b.z+sz*Math.cos(view.pitch));
    }else{
      const tilt=(view.pitch-.18)*2.2;
      const rise=Math.max(CAMERA.eye,CAMERA.chaseHeight-tilt)-CAMERA.eye;
      const clear=clearDistance(state,b,-sx,-sz,CAMERA.chaseDistance,rise);
      arm=clear<arm?clear:T.MathUtils.lerp(arm,clear,1-Math.exp(-dt*7));
      const distance=arm;
      camera.position.set(b.x-sx*distance,b.y+CAMERA.eye+rise*distance/CAMERA.chaseDistance,b.z-sz*distance);
      aim.set(b.x+sx*.6,b.y+CAMERA.eye+tilt*.45,b.z+sz*.6);camera.lookAt(aim);
    }
    world.orb.visible=!view.firstPerson&&arm>BODY_RADIUS.ball*1.4;
    try {engine.render(world.scene,camera);} finally {world.orb.visible=true;}
  }
  return {draw,setView(next){view=next;},dispose(){engine.dispose();}};
}

function exhibitionCamera(){
  const cam=new T.OrthographicCamera(-1,1,1,-1,.1,CAMERA.far);
  cam.layers.enable(TERRAIN_LAYERS.exhibition);
  return cam;
}
function fitFilm(cam,w,h,halfHeight){
  const halfWidth=halfHeight*w/h;
  if(cam.top===halfHeight&&cam.right===halfWidth)return;
  cam.top=halfHeight;cam.bottom=-halfHeight;cam.right=halfWidth;cam.left=-halfWidth;cam.updateProjectionMatrix();
}
function fixedCamera(height){
  const cam=exhibitionCamera();
  const elevation=T.MathUtils.degToRad(42),yaw=T.MathUtils.degToRad(12);
  const direction=new T.Vector3(Math.cos(elevation)*Math.sin(yaw),Math.sin(elevation),Math.cos(elevation)*Math.cos(yaw));
  const bounds=new T.Box3(new T.Vector3(BOUNDS.minX,0,BOUNDS.minZ),new T.Vector3(BOUNDS.maxX,height,BOUNDS.maxZ));
  const center=bounds.getCenter(new T.Vector3());
  cam.position.copy(center).add(direction);cam.lookAt(center);cam.updateMatrixWorld();
  const frame=bounds.applyMatrix4(cam.matrixWorldInverse).getSize(new T.Vector3());
  return {cam,fit(w,h){
    const halfHeight=Math.max(frame.y,frame.x*h/w)*.51;
    if(cam.top===halfHeight&&cam.right===halfHeight*w/h)return;
    // Keep the entire meadow between the clipping planes, including on a tall exhibition screen.
    const depthAcrossFrame=halfHeight/Math.tan(elevation);
    const distance=Math.max(46,depthAcrossFrame+2);
    cam.position.copy(center).addScaledVector(direction,distance);
    cam.far=Math.max(CAMERA.far,distance+depthAcrossFrame+height/direction.y+2);
    fitFilm(cam,w,h,halfHeight);
  }};
}
function eventDirector(){
  const camera=exhibitionCamera(),center=new T.Vector3();
  let target=null,hold=0,clock=0,lastId=-1,cycle=0,first=true,settlement=null,roomId=null;
  let wideView=false,endingFocus=null;
  function closest(list,point){
    let choice=null,best=Infinity;
    for(const item of list){const d=Math.hypot(item.x-point.x,item.z-point.z);if(d<best){best=d;choice=item;}}
    return choice;
  }
  function pick(state,event,nearby){
    const sites=state.entities.filter(e=>!e.life||e.age<e.life);
    if(event&&['death','critical','recovery'].includes(event.kind)){
      lastId=event.id;
      target={point:event,follow:event.kind==='death'?null:event.subject,wide:false,weight:event.weight};
    }else if(wideView){
      const commons={x:0,z:0,radius:1.8};
      const subject=sites.find(e=>e.id===event?.subject);
      const place=subject||(event?closest(sites,event):nearby?closest(sites,center):[commons,...sites][cycle%(sites.length+1)])||commons;
      if(event)lastId=event.id;
      target={point:place,follow:place.id,wide:true,weight:event?.weight||0};
    }else if(nearby){
      const resident=closest(state.residents,center)||state.ball;
      target={point:resident,follow:resident.id,wide:false,weight:0};
    }else if(event){
      lastId=event.id;
      const subject=state.residents.find(p=>p.id===event.subject)||state.entities.find(e=>e.id===event.subject);
      target={point:event,follow:subject?.id,wide:!!subject?.life||subject?.kind==='monolith',weight:event.weight};
    }else{
      const busy=state.residents.filter(p=>p.cargo||['build','salvage','repair','gather','visit','warm','service'].includes(p.activity));
      const choices=busy.length?busy:state.residents, resident=choices[cycle%Math.max(1,choices.length)];
      target={point:resident||state.ball,follow:resident?.id,wide:false,weight:0};
    }
    cycle++;hold=0;
  }
  function closingShot(state,dt){
    if(!endingFocus&&state.ending?.id==='extinction'){
      const last=state.deceased?.at(-1)||state.ball;
      endingFocus={x:last.x,z:last.z,size:8};
    }else if(!endingFocus){
      const live=state.entities.filter(e=>!e.life||e.age<e.life);
      const crops=live.filter(e=>e.kind==='tree'||e.kind==='garden');
      const crop=crops.reduce((most,e)=>!most||beaconExposure(state,e)>beaconExposure(state,most)?e:most,null);
      const beacon=closest(live.filter(e=>e.kind==='monolith'),crop||state.ball)||state.ball;
      const home=closest(live.filter(e=>e.kind==='home'),beacon);
      const source=state.ending?.id==='dependence'?beacon:home||state.ball;
      const neighbor=state.ending?.id==='longNight'?beacon:crop||beacon;
      const size=7+Math.hypot(source.x-neighbor.x,source.z-neighbor.z)*.75;
      endingFocus={x:(source.x+neighbor.x)/2,z:(source.z+neighbor.z)/2,size};
    }
    const {x,z,size}=endingFocus;
    // One pull back to the actual ground that figures in this ending. Let
    // the last shot rest here while the next visitor approaches the table.
    const ease=first?1:1-Math.exp(-dt*.65);
    center.lerp(tmp.set(x,.65,z),ease);
    camera.position.lerp(desired.set(x+size*.35,.65+size*.64,z+size),ease);
    camera.lookAt(center);first=false;
  }
  function update(state,dt,cover){
    if(state!==settlement){target=null;lastId=-1;first=true;settlement=state;endingFocus=null;roomId=null;}
    if(state.ended){closingShot(state,dt);return;}
    clock+=dt;hold+=dt;
    const nextWide=wideView?cover>.34:cover>.67;
    const changedView=nextWide!==wideView;
    wideView=nextWide;
    const current=state.events.filter(e=>e.round===state.round&&e.id>lastId&&state.elapsed-e.time<=CAMERA.eventAge);
    const score=e=>e.weight-(state.elapsed-e.time)*.55;
    const event=current.reduce((best,e)=>!best||score(e)>=score(best)?e:best,null);
    const interrupt=event&&hold>=CAMERA.interruptAfter&&event.weight>=Math.max(7,target?.weight||0);
    if(!target||changedView||interrupt||hold>=CAMERA.maxHold||(event&&hold>=CAMERA.hold&&event.weight>=4))
      pick(state,event,changedView&&!first);
    const point=state.residents.find(p=>p.id===target.follow)||state.entities.find(e=>e.id===target.follow)||target.point;
    const room=target.wide?null:state.entities.find(e=>e.kind==='home'&&e.age<e.life&&
      Math.abs(point.x-e.x)<HOME.insideWidth&&point.z-e.z>HOME.insideBack&&point.z-e.z<HOME.insideFront);
    const nextRoom=room?.id??null;
    const cut=first||nextRoom!==roomId||Math.hypot(point.x-center.x,point.z-center.z)>7;
    roomId=nextRoom;
    const beacon=point.kind==='monolith',warming=point.activity==='warm'&&state.entities.find(e=>e.id===point.job?.siteId);
    center.lerp(tmp.set(point.x,beacon?1.6:target.wide?1.05:.44,point.z),cut?1:1-Math.exp(-dt*6));
    const theta=warming?Math.atan2(point.x-warming.x,point.z-warming.z)+.55:
      point.kind==='home'?.24:cycle*2.39996+Math.sin(clock*.18)*.34+hold*.048;
    const size=target.wide?(point.radius||2.5):.55;
    const shotDistance=(beacon?5.9:target.wide?Math.max(3.8,size*2.1):2.80)+cover*2.8+.26*Math.cos(hold*.57);
    if(room){
      // Film the beds from the central aisle; the doorway is straight ahead in +Z.
      const aisleDistance=Math.max(.55,2.1-Math.abs(center.x-room.x));
      desired.set(room.x,.94,center.z+aisleDistance);
    }else{
      desired.set(center.x+Math.sin(theta)*shotDistance,center.y+shotDistance*.58,center.z+Math.cos(theta)*shotDistance);
    }
    camera.position.lerp(desired,cut?1:1-Math.exp(-dt*4.6));
    const horizontal=Math.hypot(camera.position.x-center.x,camera.position.z-center.z);
    camera.position.y=Math.max(camera.position.y,center.y+horizontal*.17);
    camera.lookAt(center);first=false;
  }
  return {camera,update,fit(w,h){
    const distance=camera.position.distanceTo(center);
    const pitchSin=(camera.position.y-center.y)/distance;
    const pitchCos=Math.sqrt(Math.max(0,1-pitchSin*pitchSin));
    // From the aisle, the bottom of an orthographic film can otherwise start below the floor.
    const floorLimit=(camera.position.y-camera.near*pitchSin-.01)/Math.max(.001,pitchCos);
    fitFilm(camera,w,h,Math.min(floorLimit,Math.max(.44,distance*CAMERA.directorFrameRatio)));
  }};
}

export function createExhibition(world){
  let active=null,onFrame=()=>{};
  function connected(){
    if(!active||active.win.closed)return false;
    try{return active.engine.domElement.ownerDocument===active.win.document&&active.engine.domElement.isConnected;}
    catch{return false;}
  }
  function detach(close=false){
    if(!active)return;
    const old=active;active=null;
    old.doc.removeEventListener('dblclick',old.fullscreen);
    old.engine.dispose();old.engine.forceContextLoss();
    if(close&&old.win!==window&&!old.win.closed)old.win.close();
  }
  function open(){
    if(connected()){active.win.focus();return true;}
    detach();
    // Keep the simulation, input devices and graph in B. A can close and reconnect mid-round.
    const win=window.open('','_blank','popup=yes,width=1100,height=760');
    if(!win)return false;
    try{return mount(win);}catch(error){win.close();throw error;}
  }
  function mount(win){
    detach();
    try {
      const doc=win.document;doc.title=DISPLAY_TITLE;doc.documentElement.lang='zh-CN';
      const style=doc.createElement('style');style.textContent=DISPLAY_CSS;doc.head.append(style);
      const film=doc.createElement('canvas');film.id='world-film';
      const prints=doc.createElement('div');prints.id='print';
      const sheets={};
      for(const [key,label] of [['sound','声场'],['video','桌面光场'],['life','居民群像']]){
        const sheet=doc.createElement('canvas');sheet.setAttribute('aria-label',label);prints.append(sheet);sheets[key]=sheet;
      }
      doc.body.replaceChildren(film,prints);
      // Only a real gesture can enter fullscreen; no control covers the exhibition film.
      const fullscreen=()=>{doc.documentElement.requestFullscreen?.().catch(()=>{});};
      const engine=renderer(film);engine.setScissorTest(true);
      active={win,doc,fullscreen,engine,fixed:fixedCamera(world.overviewHeight),director:eventDirector(),art:createInputArt(sheets),artTime:0};
      doc.addEventListener('dblclick',fullscreen);
      const tick=()=>{
        if(active?.win!==win||win.closed)return;
        win.requestAnimationFrame(tick);onFrame();
      };
      win.requestAnimationFrame(tick);
      return true;
    }catch(error){detach();throw error;}
  }
  function draw(state,sample,dt){
    if(!active)return;
    if(!connected()){detach();return;}
    const {win,engine,fixed,director,art}=active;
    const w=win.innerWidth,h=win.innerHeight;
    if(!w||!h||win.document.hidden)return;
    resize(engine,w,h,win);
    const rail=Math.round(w/4),detail=Math.round(h/4),sceneWidth=w-rail;
    fixed.fit(sceneWidth,h);
    engine.setViewport(rail,0,sceneWidth,h);engine.setScissor(rail,0,sceneWidth,h);
    engine.render(world.scene,fixed.cam);
    director.update(state,dt,world.cloudCover);director.fit(rail,detail);
    engine.setViewport(0,0,rail,detail);engine.setScissor(0,0,rail,detail);
    engine.render(world.scene,director.camera);
    active.artTime+=dt;
    if(active.artTime>=1/24||active.artWidth!==w||active.artHeight!==h||active.artWorld!==state){
      art(state,sample,active.artTime);active.artTime=0;active.artWidth=w;active.artHeight=h;active.artWorld=state;
    }
  }
  return {open,mount,draw,visible:()=>connected()&&!active.win.document.hidden,
    onFrame(callback){onFrame=callback;},dispose:()=>detach(true)};
}
