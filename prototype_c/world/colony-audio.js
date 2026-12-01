// Short gestures leave room for the audience's own sound. Frequencies are in Hz,
// duration and delay in seconds. A two-note reply gives touch a separate voice.
const SCORE={
  start:[[392,0,.13],[522,.105,.23]], place:[[175,0,.085]], drop:[[440,0,.12],[660,.09,.22]],
  pet:[[427,0,.13],[565,.13,.10],[496,.22,.17]], stow:[[440,0,.10],[554,.075,.11],[659,.16,.23]],
  research:[[523,0,.11],[784,.11,.18]], season:[[349,0,.22],[392,.18,.22]],
  power:[[196,0,.10],[294,.09,.12]], service:[[330,0,.09],[392,.10,.15]],
  close:[[392,0,.28],[440,.21,.28],[392,.44,.45]],
  blocked:[[148,0,.12]]
};
const PREF='ucug1505-c-game-audio';
export function createGameAudio(){
  let audio=null,enabled=true,liveMic=false;
  try{enabled=localStorage.getItem(PREF)!=='off';}catch{}
  function unlock(){
    if(!enabled)return;
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context)return;
    try{audio??=new Context();if(audio.state==='suspended')audio.resume().catch(()=>{});}catch{}
  }
  function play(key,x=0){
    if(!enabled||!audio||audio.state!=='running'||!SCORE[key])return;
    const start=audio.currentTime+.012;
    for(const [hz,delay,duration] of SCORE[key]){
      const t=start+delay,end=t+duration;
      const voice=audio.createOscillator(),env=audio.createGain();
      const pan=audio.createStereoPanner?.();
      voice.type=key==='place'||key==='blocked'?'triangle':'sine';
      voice.frequency.setValueAtTime(hz*.967,t);voice.frequency.exponentialRampToValueAtTime(hz,t+.034);
      env.gain.setValueAtTime(.0001,t);env.gain.exponentialRampToValueAtTime(liveMic?.012:.047,t+.012);
      env.gain.exponentialRampToValueAtTime(.0001,end);voice.connect(env);
      if(pan){pan.pan.value=Math.max(-.72,Math.min(.72,x/24));env.connect(pan);pan.connect(audio.destination);}
      else env.connect(audio.destination);
      voice.onended=()=>{voice.disconnect();env.disconnect();pan?.disconnect();};
      voice.start(t);voice.stop(end+.018);
    }
  }
  return {unlock,play,isOn:()=>enabled,setMicrophone(value){liveMic=value;},toggle(){
    enabled=!enabled;try{localStorage.setItem(PREF,enabled?'on':'off');}catch{}
    if(enabled){unlock();play('place');}return enabled;
  },dispose(){audio?.close().catch(()=>{});}};
}
