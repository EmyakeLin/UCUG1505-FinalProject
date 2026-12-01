import {createColony} from 'colony';
import {createDisplayFrames} from 'lan-display';
import {INTERACTION_SOUNDS} from 'play-session';

const SAMPLE_MS=100;
export async function connectLanSession({play,notify,orbReply,updated}){
  if(!['http:','https:'].includes(location.protocol))return null;
  if(!/^\/control\/?$/.test(location.pathname)){
    try{
      const probe=await fetch('/api/status',{cache:'no-store'});
      if(!probe.ok||!(await probe.json()).sharedWorld)return null;
    }catch{return null;}
  }
  const client=globalThis.crypto?.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16)).join('-');
  const placement=createColony(),newRoundPlacement=createColony({seed:1}),frames=createDisplayFrames();
  let latest,closed=false,connected=false,pendingPossess=false,releasing=false,firstFrame;
  let sampleTimer,sensorsActive=false,lastVisionBoxes='',queue=[],sending=false;
  const ready=new Promise(resolve=>{firstFrame=resolve;});
  const source=new EventSource('/api/exhibit/events?client='+encodeURIComponent(client));
  function receive(packet){
    const first=!latest;
    const controlChanged=!first&&(packet.exhibit.paused!==latest.exhibit.paused||packet.roundId!==latest.roundId);
    connected=true;
    if(!first&&packet.roundId===latest.roundId){
      if(packet.game.ended&&!latest.game.ended)play('close');
      else if(packet.game.stage!==latest.game.stage)play('season');
      if(latest.virtual&&!packet.virtual&&!packet.game.ended){
        const spot=latest.virtual;
        const gift=packet.game.events.find(e=>e.id>latest.game.serial&&e.x===spot.x&&e.z===spot.z&&e.subject);
        if(gift){play('drop',spot.x);notify(gift.text);}
      }
    }
    // Rendering receives the real pose of the ball. Only its driver gets movement and action controls.
    frames.receive(packet);
    const mine=packet.driver===client;
    if(mine)pendingPossess=false;
    if(!mine)releasing=false;
    latest={...packet,game:{...packet.game,ball:{...packet.game.ball,
      possessed:releasing?0:mine?packet.game.ball.possessed:pendingPossess?1:0}}};
    placement.state.entities=packet.game.entities;
    placement.setSilhouettes(packet.boxes,false);
    if(first)firstFrame();
    else if(controlChanged)updated();
  }
  source.onmessage=event=>receive(JSON.parse(event.data));
  source.onerror=()=>{
    if(connected)notify('与聚落的连接已中断，正在重连。');
    else if(!latest){const label=document.getElementById('startup');if(label)label.textContent='正在重新连接局域网聚落…';}
    connected=false;pendingPossess=false;releasing=false;queue=[];
  };
  async function drain(){
    if(sending)return;
    sending=true;
    while(queue.length&&connected&&!closed){
      const {body,reply}=queue.shift();
      try{
        const response=await fetch('/api/exhibit/input',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({client,...body})});
        if(!response.ok)throw Error(response.status);
        const result=await response.json();
        if(reply)reply(result);
        else if(!result.ok&&result.message)notify(result.message);
      }catch{
        reply?.({ok:false,message:'操作未能送达，请再试一次。'});
        if(!reply)notify('操作未能送达，请再试一次。');
      }
    }
    sending=false;
  }
  function enqueue(body,reply){
    if(!connected||closed)return false;
    // Pointer movement is a current direction, never a list of movements to replay later.
    const tail=queue.at(-1)?.body;
    if(tail&&(body.type==='command'&&body.action.type==='move'&&tail.type==='command'&&tail.action.type==='move'||
        body.type==='sample'&&tail.type==='sample'))queue.pop();
    queue.push({body:{...body,roundId:latest?.roundId},reply});void drain();return true;
  }
  function inspectDrop(action){
    return (latest.game.ended?newRoundPlacement:placement).inspectDrop(action);
  }
  function command(action){
    if(!connected||closed)return {ok:false,message:'经营台正在重连。'};
    const type=action.type;
    if(type==='possess'){
      if(latest.driver&&latest.driver!==client)return {ok:false,message:'另一台经营台正在操控世界球。'};
      pendingPossess=true;releasing=false;latest.game.ball.possessed=1;
    }else if(type==='release'){
      releasing=true;pendingPossess=false;latest.game.ball.possessed=0;
    }else if(type==='drop'){
      const check=inspectDrop(action);
      if(!check.ok)return check;
    }
    enqueue({type:'command',action},result=>{
      if(type==='possess'&&!result.ok){pendingPossess=false;latest.game.ball.possessed=0;updated();}
      if(result.ok)play(type==='interact'?INTERACTION_SOUNDS[action.kind]:type==='drop'?'place':type,action.x??latest.game.ball.x);
      if(result.message){
        const feedback=['interact','pet','possess'].includes(type)?orbReply:notify;
        feedback(result.message);
      }
    });
    return {ok:true};
  }
  await ready;
  return {
    get state(){return latest.game;},get boxes(){return latest.boxes;},get rate(){return latest.rate;},
    get roundId(){return latest.roundId;},displayFrame:frames.read,readExhibit:()=>latest.exhibit,pendingDrop:()=>latest.virtual,
    readBallInteractions:()=>latest.driver===client?latest.choices:[],command,inspectDrop,
    advancePlay(){},checkpoint(){},onExhibit:action=>enqueue({type:'exhibit',action}),
    resetWorld:()=>enqueue({type:'reset'}),onSceneChange:()=>enqueue({type:'change'}),
    onObjectPlaced:()=>enqueue({type:'placed'}),onPresence:value=>enqueue({type:'presence',value}),
    onSound:action=>enqueue({type:'sound',action}),
    onDrop:action=>{
      const check=inspectDrop(action);
      if(check.ok)enqueue({type:'drop',action},result=>{if(result.ok)play('drop',action.x);notify(result.message);});
      return check;
    },
    onSilhouettes:value=>{
      const signature=JSON.stringify(value);
      placement.setSilhouettes(value,false);
      if(lastVisionBoxes!==signature){lastVisionBoxes=signature;enqueue({type:'boxes',value});}
    },
    shareSensors(readSample){
      sampleTimer=setInterval(()=>{
        const value=readSample(),active=value.audio.active||value.vision.active;
        if(active||sensorsActive){enqueue({type:'sample',value});sensorsActive=active;}
      },SAMPLE_MS);
    },
    dispose(){closed=true;queue=[];clearInterval(sampleTimer);source.close();}
  };
}
