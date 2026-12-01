import {TECH} from 'colony';
import {createPlaySession} from 'play-session';
import {connectLanSession} from 'lan-control';
import {createDiorama} from 'diorama';
import {createExplorer,createExhibition} from 'lenses';
import {createConsole} from 'console-ui';
import {createSensors} from 'installation';
import {createGameAudio} from 'colony-audio';

const SAVE_KEY='ucug1505-colony-exhibit-v1',PREVIOUS_KEY='ucug1505-colony-c-winter-v1';
const SCHEDULE={frame:1/65,console:.12,checkpoint:8};
function previous(){
  try {
    const current=localStorage.getItem(SAVE_KEY);
    if(current)return JSON.parse(current);
    const older=JSON.parse(localStorage.getItem(PREVIOUS_KEY));
    return older?.game&&!older.game.ended?{game:older.game}:null;
  }catch{return null;}
}
async function start(){
  const world=await createDiorama(JSON.parse(document.getElementById('model-library').textContent));
  const exhibition=createExhibition(world),audio=createGameAudio();
  document.addEventListener('pointerdown',audio.unlock,{capture:true});
  document.addEventListener('keydown',audio.unlock,{capture:true});
  let explorer,ui,syncDeskControls,saveFailed=false;
  function save(data){
    try {localStorage.setItem(SAVE_KEY,JSON.stringify(data));saveFailed=false;}
    catch{if(!saveFailed)ui?.notify('浏览器未能保存。当前聚落可继续游玩。');saveFailed=true;}
  }
  const callbacks={play:(sound,x)=>audio.play(sound,x),save,updated:()=>{syncDeskControls?.();ui?.update();},notify:message=>ui?.notify(message),
    orbReply:message=>ui?.orbReply(message)};
  const remote=await connectLanSession(callbacks);
  const session=remote||createPlaySession(previous(),callbacks);
  const {command,advancePlay,inspectDrop,resetWorld,checkpoint,onExhibit,readExhibit,pendingDrop,readBallInteractions}=session;
  const sensors=createSensors({
    onPresence:session.onPresence,onSceneChange:session.onSceneChange,onObjectPlaced:session.onObjectPlaced,
    onDrop:session.onDrop,onSilhouettes:session.onSilhouettes,onSound:session.onSound,
    onStatus:message=>{const p=document.getElementById('sensor-status');if(p)p.textContent=message;}
  });
  remote?.shareSensors(sensors.sample);
  let sensorRound=remote?.roundId||session.state;
  function updateDesk(){
    const current=remote?.roundId||session.state;
    if(current!==sensorRound){sensorRound=current;sensors.resetDwell();}
    sensors.setDeskPaused(!!readExhibit().paused);
  }
  syncDeskControls=updateDesk;updateDesk();
  ui=createConsole({
    root:document.body,state:()=>session.state,tech:TECH,command,
    readExhibit,onExhibit,inspectDrop,pendingDrop,
    readBallInteractions,isSoundOn:audio.isOn,onSoundToggle:audio.toggle,
    openDisplay:remote?()=>!!window.open('/display','_blank'):exhibition.open,setView:view=>explorer?.setView(view),
    onMicrophone:sensors.microphone,onCamera:sensors.camera,onCalibrate:sensors.calibrate,onBackground:sensors.background,
    onRegisterMonolith:sensors.registerMonolith,onClearMonolith:sensors.clearMonolith,readMonolithStatus:sensors.monolithStatus,resetWorld
  });
  document.getElementById('sensor-preview').append(sensors.preview);
  explorer=createExplorer(document.getElementById('explore'),world);document.getElementById('startup')?.remove();
  let last=performance.now(),animationTime=0,uiWait=Infinity,saveWait=0,closed=false;
  function frame(){
    if(closed)return;
    const now=performance.now(),dt=(now-last)/1000;
    if(dt<SCHEDULE.frame)return;
    last=now;
    updateDesk();
    if(document.hidden&&!exhibition.visible())return;
    advancePlay();
    const visualDt=readExhibit().paused?0:Math.min(dt,.12);
    animationTime+=visualDt;uiWait+=dt;saveWait+=dt;
    const localSample=sensors.sample();
    const display=remote?.displayFrame();
    const state=display?.game||session.state,sample=display?.sample||localSample;
    audio.setMicrophone(localSample.audio.active);
    world.sync(state,sample,display?.boxes||session.boxes,animationTime,visualDt,display?.rate??session.rate);
    if(!document.hidden)explorer.draw(state,visualDt);
    exhibition.draw(state,sample,visualDt);
    if(uiWait>=SCHEDULE.console){ui.update();uiWait=0;}
    if(saveWait>=SCHEDULE.checkpoint&&!state.ended){checkpoint();saveWait=0;}
  }
  function schedule(){if(closed)return;requestAnimationFrame(schedule);frame();}
  exhibition.onFrame(frame);requestAnimationFrame(schedule);checkpoint();
  window.addEventListener('pagehide',event=>{
    advancePlay();checkpoint();
    if(event.persisted)return;
    closed=true;remote?.dispose();exhibition.dispose();sensors.dispose();ui.dispose();explorer.dispose();
    document.removeEventListener('pointerdown',audio.unlock,true);
    document.removeEventListener('keydown',audio.unlock,true);audio.dispose();
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden){advancePlay();checkpoint();}});
}
const displayPage=/^\/display\/?$/.test(location.pathname);
(displayPage?import('lan-display').then(module=>module.startLanDisplay()):start()).catch(error=>{
  console.error(error);
  const panel=document.getElementById('startup')||document.body.appendChild(document.createElement('p'));
  panel.textContent='聚落未能启动。请在支持 WebGL 的浏览器中打开。 '+error.message;
});
