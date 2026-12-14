// The soundtrack has its own continuous playhead. Race phases only drive effects.
const TRACK=new URL('./assets/medium-alert-loop.mp3',import.meta.url);
const MUSIC_LEVEL=.43;
export function raceAudio(musicButton,effectsButton) {
  let ctx, master, music, game, effects, bed, engineGain, motorFilter, roadGain, crowdGain;
  let timer, disposed=false, noise, track, loadingTrack, phase='grid';
  const enabled={music:false,effects:false},buttons={music:musicButton,effects:effectsButton};
  let publicMotion=0, motionAt=-Infinity, crowdLevel=.3;
  const active=new Set(), persistent=[], motors=[], lastCue=new Map();
  const hz=n=>440*2**((n-69)/12);
  const live=()=>ctx?.state==='running'&&!document.hidden&&!disposed;
  const effectsLive=()=>enabled.effects&&live();
  function own(source,nodes){
    active.add(source);
    source.onended=()=>{active.delete(source);source.disconnect();nodes.forEach(n=>n.disconnect());};
  }
  function voice(bus,freq,at,len,vol,type='triangle',end=freq){
    const o=ctx.createOscillator(),g=ctx.createGain();
    o.type=type;o.frequency.setValueAtTime(freq,at);o.frequency.exponentialRampToValueAtTime(end,at+len);
    g.gain.setValueAtTime(.0001,at);g.gain.linearRampToValueAtTime(vol,at+Math.min(.022,len*.2));g.gain.exponentialRampToValueAtTime(.0001,at+len);
    o.connect(g).connect(bus);own(o,[g]);o.start(at);o.stop(at+len+.01);
  }
  function air(bus,at,len,level,filter,freq){
    const s=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain();
    s.buffer=noise;s.loop=true;f.type=filter;f.frequency.value=freq;f.Q.value=.55;
    g.gain.setValueAtTime(.0001,at);g.gain.linearRampToValueAtTime(level,at+Math.min(.12,len*.28));
    g.gain.exponentialRampToValueAtTime(.0001,at+len);s.connect(f).connect(g).connect(bus);own(s,[f,g]);s.start(at);s.stop(at+len+.01);
  }
  function motionMix(){
    if(!ctx)return;
    const now=ctx.currentTime,race=phase==='race',exhibit=phase==='exhibition';
    // Public normalized speed only. Stale frames fade out rather than predict the race.
    const speed=race&&now-motionAt<.35?publicMotion:exhibit?.42:race&&motionAt===-Infinity?.54:0;
    motors.forEach((motor,i)=>motor.frequency.setTargetAtTime((43+speed*127)*(i===2?.5:1),now,.09));
    motorFilter.frequency.setTargetAtTime(340+speed*1300,now,.12);
    engineGain.gain.setTargetAtTime((race||exhibit)&&speed>0?.045+speed*.065:0,now,.12);
    roadGain.gain.setTargetAtTime(speed*speed*.055,now,.2);
    crowdGain.gain.setTargetAtTime((race?.021:.014)*crowdLevel,now,.4);
  }
  function duck(amount=.3){
    if(!enabled.music)return;
    const now=ctx.currentTime;
    music.gain.cancelScheduledValues(now);music.gain.setTargetAtTime(amount,now,.025);
    music.gain.setTargetAtTime(MUSIC_LEVEL,now+.3,.24);
  }
  function tick(){
    if(effectsLive())motionMix();
  }
  function startMusic(){
    if(track||loadingTrack)return;
    const request=loadingTrack=new AbortController();
    fetch(TRACK,{signal:request.signal}).then(response=>{
      if(!response.ok||response.status===204)throw new Error('Soundtrack unavailable');
      return response.arrayBuffer();
    }).then(bytes=>request.signal.aborted?null:ctx.decodeAudioData(bytes)).then(buffer=>{
      if(!buffer||disposed||request.signal.aborted)return;
      const source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;
      source.connect(music);source.start();track=source;
    }).catch(()=>{/* Game effects still work; turning Music back on can retry. */})
      .finally(()=>{if(loadingTrack===request)loadingTrack=null;});
  }
  function sync(){
    if(!ctx||disposed)return;
    const on=live()&&(enabled.music||enabled.effects),now=ctx.currentTime;
    master.gain.cancelScheduledValues(now);master.gain.setTargetAtTime(on?.7:0,now,on?.025:.009);
    game.gain.cancelScheduledValues(now);game.gain.setTargetAtTime(enabled.effects?1:0,now,.015);
    if(effectsLive()){
      bed.gain.setTargetAtTime(phase==='race'?.026:.02,now,.35);motionMix();
      if(!timer)timer=setInterval(tick,42);
    }else{
      if(timer){clearInterval(timer);timer=undefined;}
      for(const source of active){try{source.stop();}catch{/* already ended */}}
    }
  }
  function visibility(){
    if(!ctx||disposed)return;
    sync();
    if(document.hidden&&ctx.state==='running')void ctx.suspend().then(()=>{if(!document.hidden)visibility();}).catch(()=>{});
    if(!document.hidden&&(enabled.music||enabled.effects)&&ctx.state==='suspended')void ctx.resume().then(sync).catch(()=>{});
  }
  function init(){
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return false;
    ctx=new Audio();
    const gain=(value,target)=>{const g=ctx.createGain();g.gain.value=value;g.connect(target);return g;};
    const limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-12;limiter.knee.value=12;limiter.ratio.value=5;limiter.attack.value=.004;limiter.release.value=.18;limiter.connect(ctx.destination);
    master=gain(0,limiter);music=gain(0,master);game=gain(0,master);effects=gain(.74,game);bed=gain(0,game);crowdGain=gain(0,game);
    noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);const data=noise.getChannelData(0);let seed=12633;
    for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)|0;data[i]=seed/2147483648;}
    function loopNoise(bus,type,frequency){
      const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter();source.buffer=noise;source.loop=true;filter.type=type;filter.frequency.value=frequency;filter.Q.value=.6;
      source.connect(filter).connect(bus);source.start();persistent.push(source);
    }
    loopNoise(bed,'lowpass',480);loopNoise(crowdGain,'bandpass',920);
    roadGain=gain(0,game);loopNoise(roadGain,'highpass',2400);
    engineGain=gain(0,game);motorFilter=ctx.createBiquadFilter();motorFilter.type='lowpass';motorFilter.frequency.value=420;motorFilter.Q.value=.65;motorFilter.connect(engineGain);
    for(let i=0;i<3;i++){
      const engine=ctx.createOscillator(),level=gain(i===2?.3:.36,motorFilter);
      engine.type=i===2?'triangle':'sawtooth';engine.detune.value=i===1?9:-4;engine.frequency.value=48;engine.connect(level);engine.start();motors.push(engine);persistent.push(engine);
    }
    return true;
  }
  function cue(name){
    if(!effectsLive())return;
    const at=ctx.currentTime+.012;
    if(at-(lastCue.get(name)??-Infinity)<(name==='select'?.045:.18))return;
    lastCue.set(name,at);
    if(name==='select')voice(effects,400,at,.069,.08,'sine',590);
    if(name==='win'){
      duck(.2);[62,65,69,74].forEach((n,i)=>voice(effects,hz(n),at+i*.075,.42,.1,'triangle'));
      air(effects,at,.65,.1,'bandpass',1100);
    }
    if(name==='loss'){
      duck(.23);voice(effects,hz(50),at,.42,.15,'triangle',hz(38));
      air(effects,at+.08,.24,.065,'lowpass',700);
    }
    if(name==='tie'){
      duck(.25);voice(effects,hz(62),at,.42,.09,'sine');
      voice(effects,hz(69),at+.06,.36,.065,'triangle');
    }
    if(name==='boost'){
      voice(effects,65,at,.24,.13,'sine',148);
      air(effects,at+.025,.23,.07,'bandpass',1900);
    }
    if(name==='recovery'){
      voice(effects,196,at,.16,.095,'triangle',293.66);
      voice(effects,392,at+.13,.22,.07,'sine');
    }
    if(name==='wear'){
      air(effects,at,.17,.065,'highpass',3200);
      voice(effects,1870,at,.045,.045,'triangle',1420);
      voice(effects,1540,at+.075,.065,.028,'sine',1110);
    }
    if(name==='brake'){
      air(effects,at,.24,.09,'bandpass',2800);
      voice(effects,660,at,.18,.035,'sine',180);
    }
    if(name==='radio'){
      duck(.23);air(effects,at,.24,.06,'bandpass',2600);
      voice(effects,1180,at+.015,.055,.045,'sine');
      voice(effects,1480,at+.12,.07,.035,'sine');
    }
    if(name==='rain'){
      air(effects,at,.7,.035,'highpass',4100);
      air(effects,at,.55,.045,'bandpass',2200);
    }
    if(name==='wind')air(effects,at,1.1,.07,'lowpass',580);
    if(name==='lock'){duck();voice(effects,210,at,.13,.2,'triangle',95);voice(effects,655,at+.08,.11,.08);}
    // Keep the original square-wave pit-tool cue for existing callers and browser checks.
    if(name==='pit'){duck(.25);air(effects,at,.34,.19,'bandpass',2400);voice(effects,850,at+.12,.13,.12,'square',295);}
    if(name==='sector'){voice(effects,550,at,.13,.12);voice(effects,740,at+.095,.15,.1);}
    if(name==='crowd')air(effects,at,.95,.11,'bandpass',980);
    if(name==='lap'||name==='finish'){
      duck(.2);air(effects,at,.7,.1,'bandpass',840);
      const freq=hz(name==='finish'?74:69);
      voice(effects,freq,at,.32,.085,'sine');
      voice(effects,freq*1.483,at,.13,.025,'sine');
      voice(effects,hz(62),at+.16,.35,.08,'triangle');
      if(name==='finish'){phase='finish';sync();}
    }
  }
  function label(key,value){
    const button=buttons[key];button.setAttribute('aria-pressed',String(enabled[key]));
    button.querySelector('b').textContent=value??(enabled[key]?'on':'off');
  }
  function setChannel(key,on){
    enabled[key]=on;label(key);
    if(music){
      const now=ctx.currentTime;
      music.gain.cancelScheduledValues(now);
      music.gain.setTargetAtTime(enabled.music?MUSIC_LEVEL:0,now,.015);
    }
    sync();
  }
  for(const [key,button] of Object.entries(buttons)){
    let revision=0;
    label(key);
    button.onclick=async()=>{
      if(disposed)return;
      const ticket=++revision,on=!enabled[key];
      try{
        if(!ctx&&!init()){
          for(const [channel,control] of Object.entries(buttons)){label(channel,'unavailable');control.disabled=true;}
          return;
        }
        setChannel(key,on);
        if(!on)return;
        await ctx.resume();
        if(disposed||ticket!==revision)return;
        sync();
        if(key==='music')startMusic();else cue('select');
      }catch{if(!disposed&&ticket===revision)setChannel(key,false);}
    };
  }
  document.addEventListener('visibilitychange',visibility);
  return {
    cue,
    setPhase(nextPhase){
      if(disposed)return;
      phase=['exhibition','race','finish'].includes(nextPhase)?nextPhase:'grid';
      if(phase!=='race'){publicMotion=0;motionAt=-Infinity;}sync();
    },
    // Optional: the same public normalized race speed array accepted by scene.setFrame.
    setMotion(frame={}){
      if(disposed||!ctx)return;
      const speed=Array.isArray(frame.speed)?frame.speed.filter(Number.isFinite):[];
      publicMotion=speed.length?Math.max(0,Math.min(1,speed.reduce((a,b)=>a+b,0)/speed.length)):0;
      motionAt=ctx.currentTime; // The 42 ms scheduler owns all engine automation.
    },
    setCrowd(level){if(Number.isFinite(level))crowdLevel=Math.max(0,Math.min(1,level));if(effectsLive())motionMix();},
    finish(){cue('finish');},
    dispose(){
      if(disposed)return;
      disposed=true;clearInterval(timer);document.removeEventListener('visibilitychange',visibility);
      for(const source of active){try{source.stop();}catch{/* already ended */}}
      for(const [key,button] of Object.entries(buttons)){enabled[key]=false;label(key);button.onclick=null;}
      for(const source of persistent){try{source.stop();}catch{/* already stopped */}}
      loadingTrack?.abort();track?.stop();track?.disconnect();track=null;
      if(ctx)void ctx.close();
    },
  };
}
