// Both entry points run this settlement using the same real-time clock and inputs.
import {createColony,ROUND_SECONDS} from './colony.mjs';
import {createExhibitClock,PACE,STORY_MINUTES_PER_SECOND} from './exhibit-clock.mjs';
const SCHEDULE={dwell:3};
const FORM={round:[1.6,1.5],long:[2.5,1],block:[2,1.85],monolith:[2,1.85]};
export const INTERACTION_SOUNDS={gatherWood:'place',gatherFood:'place',gatherStone:'place',unload:'stow',
  craft:'research',encourage:'pet',serviceFilter:'service',feedResident:'stow'};

export function createPlaySession(saved,{play=()=>{},save=()=>{},updated=()=>{},notify=()=>{}}={}) {
  let colony=createColony({saved:saved?.game});
  let paused=!!saved?.paused;
  let exhibit=createExhibitClock(colony.restored?saved?.clock:null);
  let inputMode=exhibit.state.manual?'speed':(saved?.inputMode==='proximity'?'proximity':'buttons');
  let proximity=Math.max(0,Math.min(1,Number(saved?.proximity)||0));
  let simulatedPresent=colony.restored&&!!saved?.simulatedPresent, cameraPresent=false;
  let lastWall=colony.restored&&Number.isFinite(saved?.savedAt)?Math.min(Date.now(),saved.savedAt):Date.now();
  let virtual=null,physical=[],boxes=[],walking=false;
  if(colony.restored&&!colony.state.ended&&saved?.virtual){
    const p=saved.virtual;
    if(Object.hasOwn(FORM,p.shape)&&Number.isFinite(p.remaining)&&p.remaining>0&&p.remaining<=SCHEDULE.dwell&&colony.inspectDrop(p).ok){
      const [width,depth]=FORM[p.shape];
      virtual={type:'drop',shape:p.shape,color:p.color,x:p.x,z:p.z,width,depth,remaining:p.remaining};
    }
  }
  function refreshBoxes(){
    boxes=virtual?[...physical,virtual]:physical;
    colony.setSilhouettes(boxes,!colony.state.ended);
  }
  function snapshot(){
    return {paused,game:colony.state,clock:exhibit.snapshot(),inputMode,proximity,simulatedPresent,virtual,savedAt:lastWall};
  }
  function checkpoint(){save(snapshot());}
  function apply(action){
    const result=colony.command(action);
    const sound=action.type==='interact'?INTERACTION_SOUNDS[action.kind]:action.type;
    if(result.ok)play(sound,action.x??colony.state.ball.x);
    else if(action.type==='drop')play('blocked',action.x);
    return result;
  }
  function intervention(){
    if(paused)return;
    if(exhibit.state.manual){exhibit.setManual(false);inputMode='buttons';}
    exhibit.interact();
  }
  function advancePlay(){
    const stamp=Date.now(),delta=(stamp-lastWall)/1000;
    if(delta<=0)return;
    lastWall=stamp;
    if(paused)return;
    if(colony.state.ended){
      exhibit.advance(delta);
      return;
    }
    const stage=colony.state.stage;
    // Even if both windows were suspended for days, only ten world days remain.
    let left=Math.min(delta,(ROUND_SECONDS-colony.state.elapsed)*STORY_MINUTES_PER_SECOND/PACE.slow+.01);
    while(left>1e-8&&!colony.state.ended){
      const held=walking&&colony.state.ball.possessed>0;
      if(held)exhibit.interact();
      const portion=Math.min(left,virtual?virtual.remaining:Infinity,held ? .1 : 1);
      colony.step(exhibit.advance(portion),portion);
      left-=portion;
      if(virtual){
        virtual.remaining-=portion;
        if(virtual.remaining<=1e-8||colony.state.ended){
          const object=virtual;virtual=null;refreshBoxes();
          if(!colony.state.ended)notify(apply(object).message);
        }
      }
    }
    if(colony.state.ended){
      walking=false;play('close');checkpoint();updated();
    }else if(colony.state.stage!==stage){play('season');checkpoint();}
  }
  // After the ending the last exhibition scene stays to be revisited. A new
  // object on the desk can begin the next round with the same camera calibration.
  function resetWorld(){
    colony=createColony();paused=false;walking=false;virtual=null;physical=[];
    exhibit=createExhibitClock();inputMode=inputMode==='speed'?'buttons':inputMode;updatePresence();
    lastWall=Date.now();refreshBoxes();checkpoint();updated();
  }
  function inspectDrop(action){
    if(!colony.state.ended)return colony.inspectDrop(action);
    // All new settlements use the same initial plots.
    return (nextWorldPreview??=createColony({seed:1})).inspectDrop(action);
  }
  let nextWorldPreview=null;
  function command(action){
    advancePlay();
    if(paused&&action.type!=='release')return {ok:false,message:'请先继续本局。'};
    if(action.type==='drop'){
      if(virtual)return {ok:false,message:'桌上已有一个正在成形的物件。'};
      const check=inspectDrop(action);
      if(!check.ok){play('blocked',action.x);return check;}
      if(colony.state.ended)resetWorld();
      intervention();
      const [width,depth]=FORM[action.shape];
      virtual={...action,width,depth,remaining:SCHEDULE.dwell};refreshBoxes();
      play('place',action.x);checkpoint();
      return {ok:true,message:'物件已放在桌面，静置三秒后生成。'};
    }
    const result=apply(action);
    if(result.ok){
      if(action.type==='move'){
        const moving=Math.hypot(action.dx||0,action.dz||0)>.01;
        // An intentional stop or a turn is also the visitor's latest input.
        if(moving||walking||Number.isFinite(action.heading))intervention();
        walking=moving;
      }else if(action.type==='release'){
        walking=false;
      }else{
        if(['possess','interact','pet','priority','power','research'].includes(action.type))intervention();
        checkpoint();
      }
    }
    return result;
  }
  function updatePresence(){exhibit.presence(simulatedPresent||cameraPresent);}
  function onExhibit(action){
    advancePlay();
    if(action.type==='pause'){
      if(typeof action.value!=='boolean')return;
      paused=action.value;if(!paused)updatePresence();if(paused){walking=false;if(colony.state.ball.possessed)colony.command({type:'move',dx:0,dz:0});}
      checkpoint();updated();return;
    }
    if(paused)return;
    switch(action.type){
      case 'inputMode':
        if(!['buttons','proximity','speed'].includes(action.mode))return;
        inputMode=action.mode;exhibit.setManual(inputMode==='speed');
        if(inputMode==='proximity'){proximity=simulatedPresent?1:0;}
        break;
      case 'presence':
        if(inputMode!=='buttons')return;
        simulatedPresent=!!action.present;proximity=simulatedPresent?1:0;updatePresence();break;
      case 'proximity':
        if(inputMode!=='proximity'||!Number.isFinite(action.value))return;
        proximity=Math.max(0,Math.min(1,action.value));
        if(proximity>=.6)simulatedPresent=true;
        if(proximity<=.4)simulatedPresent=false;
        updatePresence();break;
      case 'speed':
        if(inputMode!=='speed')return;
        exhibit.setRate(action.rate);break;
      default:return;
    }
    checkpoint();updated();
  }
  refreshBoxes();updatePresence();advancePlay();
  return {
    get state(){return colony.state;},get boxes(){return boxes;},get rate(){return exhibit.state.rate;},
    readExhibit:()=>({...exhibit.state,paused,inputMode,proximity}),pendingDrop:()=>virtual,
    readBallInteractions:()=>colony.ballInteractions(),snapshot,checkpoint,command,advancePlay,inspectDrop,resetWorld,onExhibit,
    onPresence:present=>{advancePlay();cameraPresent=present;if(!paused)updatePresence();},
    onSceneChange:()=>{advancePlay();intervention();},
    onObjectPlaced:()=>{advancePlay();if(!paused&&colony.state.ended)resetWorld();},
    onDrop:action=>{
      advancePlay();if(paused||colony.state.ended)return {ok:false};
      const result=apply(action);notify(result.message);if(result.ok)checkpoint();return result;
    },
    onSilhouettes:next=>{advancePlay();if(!paused){physical=next;refreshBoxes();}},
    onSound:action=>{advancePlay();if(!paused&&!colony.state.ended)colony.command(action);},
  };
}
