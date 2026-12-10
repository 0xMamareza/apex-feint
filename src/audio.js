// Original "Breakwater / 136": broken drums, D-minor sub and a sparse steel ID.
// Synthesized locally; no recordings, services, licenses or sound before opt-in.
export function raceAudio(button) {
  let ctx, master, music, effects, bed, engineGain, motorFilter, roadGain, crowdGain, musicFilter, idleGain;
  let timer, enabled=false, disposed=false, noise, phase='grid', beat=0, next=0;
  let publicMotion=0, motionAt=-Infinity, crowdLevel=.3;
  const active=new Set(), persistent=[], motors=[], lastCue=new Map();
  const hz=n=>440*2**((n-69)/12), step=60/136/4;
  const roots=[38,38,34,34,36,36,38,33];
  const kicks=[[0,3,7,10],[0,6,10,14],[0,3,8,11],[0,7,10]];
  const subs=[[0,3,6,10,14],[0,6,10],[0,3,8,11],[0,7,14]];
  const live=()=>enabled&&ctx?.state==='running'&&!document.hidden&&!disposed;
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
    const now=ctx.currentTime;
    music.gain.cancelScheduledValues(now);music.gain.setTargetAtTime(amount,now,.025);
    music.gain.setTargetAtTime(phase==='race'?.43:.48,now+.3,.24);
  }
  function tick(){
    if(!live())return;
    motionMix();
    if(next<ctx.currentTime)next=ctx.currentTime+.035;
    while(next<ctx.currentTime+.13){
      const pos=beat%16,bar=Math.floor(beat/16)%8,phrase=Math.floor(beat/128)%2;
      const race=phase==='race',exhibit=phase==='exhibition',finish=phase==='finish';
      const moving=race||exhibit,breakdown=bar===7&&pos>=8,root=roots[bar];
      // Alternating broken bars and an eighth-bar air pocket; never a toy arp.
      if(moving&&!breakdown&&kicks[bar%4].includes(pos)&&(race||pos===0||pos===10)){
        voice(music,145,next,.2,race?.32:.24,'sine',42);
        air(music,next,.025,.025,'highpass',4200);
      }
      if(moving&&!breakdown&&subs[bar%4].includes(pos)&&(race||pos===0||pos===6)){
        const note=root+(pos===14&&bar%2===0?7:0),len=pos===0?.34:.21;
        voice(music,hz(note),next,len,.19,'sine');
        voice(music,hz(note+12),next,len*.8,.032,'triangle');
      }
      if(moving&&!breakdown&&(pos===4||pos===12)){
        air(music,next,.12,race?.16:.09,'bandpass',1850);
        voice(music,184,next,.085,.075,'triangle',112);
      }
      if(moving&&!breakdown&&[2,6,9,14].includes(pos)&&(race||pos===6)){
        air(music,next+(pos===9?.009:0),pos===14?.075:.035,pos===9?.018:.034,'highpass',7100);
      }
      if(race&&bar%4===3&&pos===15&&!breakdown)air(music,next,.055,.036,'bandpass',2600);
      // Three inharmonic steel hits over four bars identify the score, with space.
      if(moving&&((bar%4===0&&(pos===0||pos===3))||(bar%4===1&&pos===14))){
        const note=pos===3?75:pos===14?69:74,freq=hz(note+(phrase&&bar>=4?-12:0));
        voice(music,freq,next,.28,.034,'sine');
        voice(music,freq*1.483,next,.13,.012,'sine');
      }
      // Decisions lose the drums and bright ID; finish is a spacious resolving bed.
      if(pos===0&&(bar%2===0||moving)){
        const level=moving?.021:finish?.043:.032;
        voice(music,hz(root+12),next,finish?1.35:1.1,level,'triangle');
        voice(music,hz(root+(finish?19:22)),next,1.25,level*.6,'sine');
      }
      if(!moving&&!finish&&bar%2===1&&pos===8)air(music,next,.16,.018,'bandpass',760);
      next+=step;beat++;
    }
  }
  function sync(){
    if(!ctx||disposed)return;
    if(enabled&&!document.hidden&&ctx.state==='suspended'){
      void ctx.resume().then(()=>{if(!disposed)sync();}).catch(()=>{});return;
    }
    const on=live(),now=ctx.currentTime;
    master.gain.cancelScheduledValues(now);master.gain.setTargetAtTime(on?.7:0,now,on?.025:.009);
    music.gain.setTargetAtTime(phase==='race'?.43:.48,now,.2);
    idleGain.gain.setTargetAtTime(phase==='grid'?.03:phase==='finish'?.02:0,now,.16);
    musicFilter.frequency.setTargetAtTime(phase==='race'?7800:phase==='exhibition'?5600:1800,now,.25);
    bed.gain.setTargetAtTime(phase==='race'?.026:.02,now,.35);motionMix();
    if(on&&!timer){next=now+.04;tick();timer=setInterval(tick,42);}
    if(!on){
      if(timer){clearInterval(timer);timer=undefined;}
      for(const source of active){try{source.stop();}catch{/* already ended */}}
      if(document.hidden&&ctx.state==='running')void ctx.suspend().catch(()=>{});
    }
  }
  function init(){
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return false;
    ctx=new Audio();
    const gain=(value,target)=>{const g=ctx.createGain();g.gain.value=value;g.connect(target);return g;};
    const limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-12;limiter.knee.value=12;limiter.ratio.value=5;limiter.attack.value=.004;limiter.release.value=.18;limiter.connect(ctx.destination);
    master=gain(0,limiter);musicFilter=ctx.createBiquadFilter();musicFilter.type='lowpass';musicFilter.frequency.value=1550;musicFilter.Q.value=.55;musicFilter.connect(master);
    music=gain(.48,musicFilter);effects=gain(.74,master);bed=gain(0,master);crowdGain=gain(0,master);
    // A soft D/A pedal keeps decision audio present without restarting a melody.
    idleGain=gain(0,music);
    for(const note of [50,57]){
      const tone=ctx.createOscillator(),level=gain(.5,idleGain);
      tone.type='sine';tone.frequency.value=hz(note);tone.connect(level);tone.start();persistent.push(tone);
    }
    noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);const data=noise.getChannelData(0);let seed=12633;
    for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)|0;data[i]=seed/2147483648;}
    function loopNoise(bus,type,frequency){
      const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter();source.buffer=noise;source.loop=true;filter.type=type;filter.frequency.value=frequency;filter.Q.value=.6;
      source.connect(filter).connect(bus);source.start();persistent.push(source);
    }
    loopNoise(bed,'lowpass',480);loopNoise(crowdGain,'bandpass',920);
    roadGain=gain(0,master);loopNoise(roadGain,'highpass',2400);
    engineGain=gain(0,master);motorFilter=ctx.createBiquadFilter();motorFilter.type='lowpass';motorFilter.frequency.value=420;motorFilter.Q.value=.65;motorFilter.connect(engineGain);
    for(let i=0;i<3;i++){
      const engine=ctx.createOscillator(),level=gain(i===2?.3:.36,motorFilter);
      engine.type=i===2?'triangle':'sawtooth';engine.detune.value=i===1?9:-4;engine.frequency.value=48;engine.connect(level);engine.start();motors.push(engine);persistent.push(engine);
    }
    return true;
  }
  function cue(name){
    if(!live())return;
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
  const label=value=>{const b=button.querySelector('b');if(b)b.textContent=value;else button.textContent=`Sound ${value}`;};
  button.setAttribute('aria-pressed','false');
  button.onclick=async()=>{
    if(disposed)return;
    try{
      if(!ctx&&!init()){label('unavailable');button.setAttribute('aria-label','Sound unavailable in this browser');button.disabled=true;return;}
      enabled=!enabled;button.setAttribute('aria-pressed',String(enabled));label(enabled?'on':'off');
      if(enabled)await ctx.resume();sync();if(enabled)cue('select');
    }catch{enabled=false;button.setAttribute('aria-pressed','false');label('off');sync();}
  };
  document.addEventListener('visibilitychange',sync);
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
    setCrowd(level){if(Number.isFinite(level))crowdLevel=Math.max(0,Math.min(1,level));if(live())motionMix();},
    finish(){cue('finish');},
    dispose(){
      if(disposed)return;
      enabled=false;sync();disposed=true;clearInterval(timer);document.removeEventListener('visibilitychange',sync);button.onclick=null;
      button.setAttribute('aria-pressed','false');label('off');
      for(const source of persistent){try{source.stop();}catch{/* already stopped */}}
      if(ctx)void ctx.close();
    },
  };
}
