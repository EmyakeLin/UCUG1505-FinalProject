// The LAN sends ten world samples per second. Between them each screen draws
// movement between known poses, without advancing a second simulation.
export function createDisplayFrames(){
  let frame=null,receivedAt=0,duration=0,moves=[],startAction=0,startDate=0,endAction=0,endDate=0;
  function read(now=performance.now()){
    if(!frame||duration===0)return frame;
    const t=Math.min(1,Math.max(0,(now-receivedAt)/duration));
    for(const {out,from,to,turn} of moves){
      out.x=from.x+(to.x-from.x)*t;out.z=from.z+(to.z-from.z)*t;
      if(Number.isFinite(turn))out.heading=from.heading+turn*t;
    }
    frame.game.actionElapsed=startAction+(endAction-startAction)*t;
    frame.game.elapsed=startDate+(endDate-startDate)*t;
    return frame;
  }
  function receive(packet,now=performance.now()){
    const next=packet.game,previous=read(now);
    const sameRound=previous&&previous.roundId===packet.roundId;
    const gap=now-receivedAt;
    const animate=sameRound&&!packet.exhibit?.paused&&!next.ended&&gap>0&&gap<500&&next.actionElapsed>=previous.game.actionElapsed;
    const old=sameRound?previous.game:null;
    moves=[];
    function pose(actor,before){
      if(!animate||!before)return actor;
      const out={...actor};
      const delta=actor.heading-before.heading;
      moves.push({out,from:before,to:actor,turn:Math.atan2(Math.sin(delta),Math.cos(delta))});
      return out;
    }
    const residents=new Map(old?.residents.map(actor=>[actor.id,actor]));
    const wildlife=new Map(old?.entities.filter(e=>e.kind==='grazer').map(e=>[e.id,e]));
    const ball=pose(next.ball,old?.ball);
    const people=next.residents.map(p=>pose(p,residents.get(p.id)));
    const sites=next.entities.map(e=>e.kind==='grazer'?pose(e,wildlife.get(e.id)):e);
    startAction=old?.actionElapsed??next.actionElapsed;endAction=next.actionElapsed;
    startDate=old?.elapsed??next.elapsed;endDate=next.elapsed;
    const game=Object.assign(old||{},next,{ball,residents:people,entities:sites});
    frame={...packet,game};
    receivedAt=now;duration=animate?Math.min(150,gap):0;
    return read(now);
  }
  return {receive,read};
}

export async function startLanDisplay(){
  document.title='小球世界 · 世界展映';
  const status=document.getElementById('startup');
  status.textContent='正在连接聚落…';
  const [{createDiorama},{createExhibition}]=await Promise.all([import('diorama'),import('lenses')]);
  const world=await createDiorama(JSON.parse(document.getElementById('model-library').textContent));
  const exhibition=createExhibition(world),frames=createDisplayFrames();
  let mounted=false,source,lastDraw=0,animationTime=0,retryNotice;
  function connect(){
    source=new EventSource('/api/exhibit/events');
    source.onmessage=event=>{
      const packet=JSON.parse(event.data);
      if(!packet.game)return;
      frames.receive(packet);
      clearTimeout(retryNotice);
      if(!mounted){
        try{exhibition.mount(window);mounted=true;}
        catch(error){
          source.close();console.error(error);
          status.textContent='无法打开展示画面。请使用支持 WebGL 的浏览器。';
          document.body.append(status);return;
        }
      }
      status.remove();
    };
    source.onerror=()=>{
      clearTimeout(retryNotice);
      retryNotice=setTimeout(()=>{
        status.textContent='与聚落的连接已中断，正在重连…';
        status.style.cssText='position:fixed;bottom:0;right:0;margin:1rem;padding:.5rem 1rem;background:#f5f1e7;color:#26392e';
        document.body.append(status);
      },1000);
    };
  }
  exhibition.onFrame(()=>{
    if(document.hidden)return;
    const now=performance.now(),frame=frames.read(now);
    if(!frame)return;
    const dt=lastDraw&&!frame.exhibit?.paused?Math.min((now-lastDraw)/1000,.12):0;
    lastDraw=now;animationTime+=dt;
    world.sync(frame.game,frame.sample,frame.boxes,animationTime,dt,frame.rate);
    exhibition.draw(frame.game,frame.sample,dt);
  });
  window.addEventListener('pagehide',event=>{
    source.close();clearTimeout(retryNotice);
    if(!event.persisted)exhibition.dispose();
  });
  window.addEventListener('pageshow',event=>{if(event.persisted)connect();});
  connect();
}
