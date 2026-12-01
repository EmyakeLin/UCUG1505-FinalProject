import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createPlaySession} from './play-session.mjs';

const TICK_MS=100, SAVE_MS=8000, MAX_INPUT_BYTES=128*1024;
const noAudio={active:false,wave:[],bands:[],level:0,low:0,mid:0,high:0};
const noVision={active:false,field:[],mask:[],motion:[],objects:[],cols:24,rows:18};
const ok={ok:true};
const fail=message=>({ok:false,message});

export function createLanExhibit(savePath){
  const listeners=new Set(),panels=new Map();
  let session,identity,lastWorld,driver=null,lastSave=0,revision=0,dirty=false;
  function world(){
    if(!session){
      let saved;
      try{saved=JSON.parse(fs.readFileSync(savePath,'utf8'));}catch(error){if(error.code!=='ENOENT')console.warn('无法读取聚落存档',error.message);}
      session=createPlaySession(saved,{save:()=>{dirty=true;}});
      lastWorld=session.state;identity=saved?.roundId||randomUUID();dirty=true;
    }
    session.advancePlay();
    if(lastWorld!==session.state){lastWorld=session.state;identity=randomUUID();driver=null;}
    if(!session.state.ball.possessed)driver=null;
    return session;
  }
  function save(){
    if(!session)return;
    try{
      fs.mkdirSync(path.dirname(savePath),{recursive:true});
      fs.writeFileSync(savePath+'.tmp',JSON.stringify({...session.snapshot(),roundId:identity}));
      fs.renameSync(savePath+'.tmp',savePath);lastSave=Date.now();dirty=false;
    }catch(error){console.warn('无法保存局域网聚落',error.message);}
  }
  function sample(){
    let audio=noAudio,vision=noVision;
    for(const p of panels.values()){
      if(p.sample?.audio?.active)audio=p.sample.audio;
      if(p.sample?.vision?.active)vision=p.sample.vision;
    }
    return {audio,vision};
  }
  function updateSensors(){
    session.onSilhouettes([...panels.values()].flatMap(p=>p.boxes));
    session.onPresence([...panels.values()].some(p=>p.present));
  }
  function packet(){
    const current=world();
    return {game:current.state,exhibit:current.readExhibit(),virtual:current.pendingDrop(),choices:current.readBallInteractions(),
      sample:sample(),boxes:current.boxes,rate:current.rate,roundId:identity,driver,revision:++revision};
  }
  function broadcast(){
    if(!listeners.size)return;
    const line='data: '+JSON.stringify(packet())+'\n\n';
    for(const res of listeners)if(!res.writableNeedDrain)res.write(line);
  }
  const timer=setInterval(()=>{
    if(!session)return;
    world();broadcast();
    if(Date.now()-lastSave>=SAVE_MS&&(!session.state.ended||dirty))save();
  },TICK_MS);
  timer.unref();

  function act(client,input){
    const p=panels.get(client),s=world(),action=input.action;
    if(!p)return fail('经营台正在重连，请稍后再试。');
    if(input.roundId&&input.roundId!==identity)return fail('聚落已重新开局，请重试。');
    switch(input.type){
      case 'command':{
        if(!action||typeof action!=='object')return fail('无法读取操作。');
        if(['move','release','interact'].includes(action.type)&&driver!==client)return fail('请先在这台设备上操控世界球。');
        if(action.type==='possess'&&driver&&driver!==client)return fail('另一台经营台正在操控世界球。');
        const result=s.command(action);
        if(result.ok&&action.type==='possess')driver=client;
        if(result.ok&&action.type==='release')driver=null;
        return result;
      }
      case 'exhibit':if(action&&typeof action==='object'){s.onExhibit(action);if(action.type==='pause'){save();broadcast();}}break;
      case 'reset':s.resetWorld();for(const panel of panels.values())panel.boxes=[];world();save();broadcast();break;
      case 'placed':s.onObjectPlaced();break;
      case 'change':s.onSceneChange();break;
      case 'drop':if(action?.type==='drop')return s.onDrop(action);return fail('无法读取物件。');
      case 'boxes':
        if(!Array.isArray(input.value)||input.value.length>40||!input.value.every(b=>b&&[b.x,b.z,b.width,b.depth].every(Number.isFinite)))return fail('无法读取轮廓。');
        p.boxes=input.value;updateSensors();break;
      case 'presence':p.present=input.value===true;updateSensors();break;
      case 'sound':if(action?.type==='sound')s.onSound(action);break;
      case 'sample':p.sample=input.value;break;
      default:return fail('未知操作。');
    }
    return ok;
  }
  function json(res,status,data){
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(data));
  }
  function handle(req,res,url){
    if(!url.pathname.startsWith('/api/exhibit/'))return false;
    if(url.pathname==='/api/exhibit/events'&&req.method==='GET'){
      const id=url.searchParams.get('client');
      if(id&&!/^[a-zA-Z0-9-]{1,80}$/.test(id)){json(res,400,fail('无效的经营台编号。'));return true;}
      if(id)panels.set(id,{res,boxes:[],present:false,sample:null});
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive'});
      res.write('retry: 750\ndata: '+JSON.stringify(packet())+'\n\n');listeners.add(res);
      res.on('close',()=>{
        listeners.delete(res);
        if(id&&panels.get(id)?.res===res){
          panels.delete(id);updateSensors();
          if(driver===id){session.command({type:'release'});driver=null;}
          const sound=sample().audio;
          session.onSound({type:'sound',level:sound.level,low:sound.low,mid:sound.mid,high:sound.high});
        }
      });
    }else if(url.pathname==='/api/exhibit/input'&&req.method==='POST'){
      if(!req.headers['content-type']?.startsWith('application/json')||
        (req.headers.origin&&req.headers.origin!==url.origin)){json(res,403,fail('请从本机提供的经营台提交操作。'));return true;}
      let bytes=0;const parts=[];
      req.on('data',chunk=>{bytes+=chunk.length;if(bytes<=MAX_INPUT_BYTES)parts.push(chunk);});
      req.on('end',()=>{
        if(bytes>MAX_INPUT_BYTES){json(res,413,fail('输入过大。'));return;}
        try{
          const input=JSON.parse(Buffer.concat(parts));
          const result=act(input.client,input);
          json(res,200,result);
        }catch(error){json(res,400,fail('无法读取操作。'));}
      });
    }else json(res,404,fail('没有这个入口。'));
    return true;
  }
  return {handle,close(){clearInterval(timer);for(const res of listeners)res.end();save();}};
}
