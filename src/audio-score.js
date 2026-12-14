// REDLINE RELAY — original F# minor / 152 BPM industrial-electro breakbeat.
// Authored score + deterministic local synthesis. No samples, downloads or runtime DSP loops.
export const SCORE = Object.freeze({ title: 'Redline Relay', bpm: 152, key: 'F# minor', bars: 32 });
export const SIXTEENTH = 60 / SCORE.bpm / 4;
const roots = [30, 26, 33, 28];
const chords = [[54,57,61], [50,54,57], [52,57,61], [52,56,59]];
const hook = [
  [[0,73,3],[3,73,2],[6,76,2],[8,78,5],[14,76,2]],
  [[2,73,3],[6,71,2],[9,69,3],[12,68,2],[14,66,2]],
];

// Only the public presentation phase is accepted. No car, strategy or opponent data.
export function scoreStep(index, phase) {
  const pos=index%16, bar=Math.floor(index/16)%32, harmony=Math.floor(bar/2)%4;
  const moving=phase==='race'||phase==='exhibition', race=phase==='race';
  const tension=bar>=8&&bar<12, build=bar>=12&&bar<16, refrain=bar>=16&&bar<24;
  const half=bar>=24&&bar<28, fill=bar%8===7, events=[];
  const add=(instrument,note=0,length=1,gain=1,pan=0)=>events.push({instrument,note,length,gain,pan});
  if(!moving) {
    if(pos===0)chords[phase==='finish'?0:harmony].forEach((n,i)=>add('pad',n,19,phase==='finish'?.6:.42,(i-1)*.5));
    return events;
  }
  const root=roots[harmony], intensity=race?1:.66;
  // Deliberate 4-bar drum variations, ghost notes and a one-beat air pocket before the return.
  const pocket=fill&&pos>=12;
  const kickPatterns=[[0,3,8,10],[0,6,8,14],[0,3,7,10],[0,6,10,11]];
  if(!pocket&&(!tension||pos===0)&&(!half||[0,10].includes(pos))&&kickPatterns[bar%4].includes(pos))add('kick',0,1,intensity);
  if(!pocket&&!tension&&(pos===(half?8:4)||(!half&&pos===12)))add('snare',0,1,intensity);
  if(!pocket&&!tension&&race&&[7,15].includes(pos)&&bar%2===1)add('snare',0,1,.22,-.12);
  if(!pocket&&(!tension||pos%4===2)&&pos%2===0)add(pos===14?'open':'hat',0,1,(pos%4===2?.62:.35)*intensity,pos%4===2?.32:-.3);
  if(race&&!tension&&!pocket&&pos%4===3&&(refrain||build))add('hat',0,1,.22,-.4);
  if(pos===0&&bar%8===0)add('crash',0,1,.55);
  if(fill&&pos>=12&&!tension&&!half&&race)add('snare',0,1,.35+(pos-12)*.15,(pos%2?1:-1)*.25);
  if(build&&bar===15&&pos>=8&&race)add('metal',0,1,.18+(pos-8)*.04,(pos%2?1:-1)*.6);
  const bassPattern=bar%2?[0,3,6,10,14]:[0,3,6,8,11,14];
  if(!pocket&&bassPattern.includes(pos)&&(!tension||[0,10].includes(pos))) {
    add('bass',root+(pos===6?12:pos===14&&bar%2?7:0),pos===0?2.8:1.55,intensity);
  }
  if(pos===0)chords[harmony].forEach((n,i)=>add('pad',n,18,tension?.45:.24,(i-1)*.65));
  if(!tension&&!half&&[6,14].includes(pos))chords[harmony].forEach((n,i)=>add('stab',n+12,1.8,.34*intensity,(i-1)*.55));
  // Recognizable two-bar call/response, then a four-bar answer in the main refrain.
  if(!tension&&!half&&(!build||bar>=14)) {
    for(const [p,n,len] of hook[bar%2])if(pos===p) {
      const answer=refrain&&bar%4===3&&pos===14?73:n;
      add('lead',answer,len,(refrain?.9:.72)*intensity,bar%2?.13:-.13);
      if(refrain&&pos===8)add('lead',answer-12,len,.23,-.35);
    }
  }
  if((tension||half)&&pos===2)add('echo',bar%2?69:73,8,.45,bar%2?.5:-.5);
  if((bar===11||bar===27)&&pos>=8&&pos%2===0)add('metal',0,1,.13+(pos-8)*.04,(pos%4?1:-1)*.5);
  return events;
}

const hz=n=>440*2**((n-69)/12);
const tau=Math.PI*2;
function blep(p,d) {
  if(p<d){p/=d;return p+p-p*p-1;}
  if(p>1-d){p=(p-1)/d;return p*p+p+p+1;}
  return 0;
}
function saw(p,d){return 2*p-1-blep(p,d);}

// Each instrument is rendered once at opt-in and reused as native AudioBuffers.
export function renderInstrument(kind,note,sampleRate) {
  const durations={kick:.45,snare:.25,hat:.075,open:.32,crash:1.7,metal:.23,bass:.38,lead:.85,echo:1.35,pad:2.4,stab:.38};
  if(!durations[kind])throw new Error(`Unknown instrument: ${kind}`);
  const duration=durations[kind], out=new Float32Array(Math.ceil(sampleRate*duration));
  let seed=3819+note*13, low=0, low2=0, previous=0, phase=0, p2=0, p3=0, kickPhase=0;
  const f=hz(note), d=f/sampleRate;
  for(let i=0;i<out.length;i++) {
    const t=i/sampleRate;
    seed=(Math.imul(seed,1664525)+1013904223)|0;
    const noise=seed/2147483648;
    let x=0;
    if(kind==='kick') {
      const freq=46+125*Math.exp(-t*48)+42*Math.exp(-t*140);
      kickPhase+=tau*freq/sampleRate;
      x=Math.sin(kickPhase)*Math.exp(-t*11)*.94+noise*Math.exp(-t*320)*.22;
      x=Math.tanh(x*1.35)*.78;
    } else if(kind==='snare') {
      low+=.35*(noise-low);const high=noise-low;
      const snap=Math.exp(-t*25)+(t>.012?.45*Math.exp(-(t-.012)*40):0)+(t>.027?.25*Math.exp(-(t-.027)*50):0);
      x=(high*.72*snap+Math.sin(tau*185*t)*Math.exp(-t*38)*.45+Math.sin(tau*330*t)*Math.exp(-t*65)*.18)*.74;
    } else if(['hat','open','crash','metal'].includes(kind)) {
      const metal=(Math.sin(tau*4011*t)+Math.sin(tau*5867*t)+Math.sin(tau*8133*t))*.15;
      low+=.46*(noise-low);const high=noise-low;
      const decay=kind==='hat'?65:kind==='open'?15:kind==='metal'?22:3.8;
      x=(high*.7+metal*.45)*Math.exp(-t*decay)*(kind==='crash'?.42:.52);
      if(kind==='metal')x+=Math.sin(tau*1623*t)*Math.exp(-t*28)*.14;
    } else if(kind==='bass') {
      phase=(phase+d)%1;p2=(p2+d*1.007)%1;
      const raw=(saw(phase,d)+saw(p2,d*1.007))*.28+Math.sin(phase*tau)*.57;
      const cutoff=220+1600*Math.exp(-t*17), a=1-Math.exp(-tau*cutoff/sampleRate);
      low+=a*(raw-low);low2+=a*(low-low2);
      x=Math.tanh(low2*2.7)*.53*Math.min(1,t/.004)*Math.exp(-t*5);
    } else {
      phase=(phase+d)%1;p2=(p2+d*1.004)%1;p3=(p3+d*.996)%1;
      const pad=kind==='pad', stab=kind==='stab', echo=kind==='echo';
      const raw=pad?(Math.sin(phase*tau)+Math.sin(p2*tau)*.55+Math.sin(phase*tau*2)*.16)*.45:
        (saw(phase,d)+saw(p2,d*1.004)*.48+saw(p3,d*.996)*.48)*.5;
      const cutoff=pad?950:stab?2100:echo?1600:1800+3000*Math.exp(-t*12);
      const a=1-Math.exp(-tau*cutoff/sampleRate);
      low+=a*(raw-low);low2+=a*(low-low2);
      const attack=Math.min(1,t/(pad?.17:.008));
      const decay=pad?Math.min(1,(duration-t)/.8):Math.exp(-t*(stab?10:echo?3.5:3));
      x=Math.tanh(low2*1.5)*(pad?.18:stab?.27:.35)*attack*decay;
    }
    // Exact quiet endpoints prevent clicks when short gated notes are reused.
    const edge=Math.min(1,t/.0015,(duration-t)/.006);
    out[i]=x*Math.max(0,edge);
    previous+=out[i];
  }
  const dc=previous/out.length;
  for(let i=0;i<out.length;i++)out[i]-=dc*Math.sin(Math.PI*i/(out.length-1))**2;
  return out;
}

export function createScorePlayer(ctx,bus,own) {
  const bank=new Map();
  // Prewarm the finite score so the 42 ms live scheduler never synthesizes PCM.
  for(const phase of ['race','exhibition','grid','finish'])for(let i=0;i<512;i++)for(const e of scoreStep(i,phase)) {
    const key=`${e.instrument}:${e.note}`;
    if(!bank.has(key)) {
      const sampleRate=24000;
      const data=renderInstrument(e.instrument,e.note,sampleRate);
      const b=ctx.createBuffer(1,data.length,sampleRate);b.copyToChannel(data,0);bank.set(key,b);
    }
  }
  const echo=ctx.createDelay(1), feedback=ctx.createGain(), tone=ctx.createBiquadFilter(), wet=ctx.createGain();
  echo.delayTime.value=SIXTEENTH*3;feedback.gain.value=.29;tone.type='lowpass';tone.frequency.value=2700;wet.gain.value=.2;
  echo.connect(tone).connect(feedback).connect(echo);tone.connect(wet).connect(bus);
  return {
    step(index,phase,at) {
      for(const e of scoreStep(index,phase)) {
        const source=ctx.createBufferSource(), gain=ctx.createGain(), pan=ctx.createStereoPanner();
        source.buffer=bank.get(`${e.instrument}:${e.note}`);
        const musical=['bass','lead','echo','pad','stab'].includes(e.instrument);
        const length=musical?Math.min(source.buffer.duration,e.length*SIXTEENTH):source.buffer.duration;
        gain.gain.setValueAtTime(e.gain,at);gain.gain.setValueAtTime(e.gain,at+Math.max(0,length-.035));gain.gain.linearRampToValueAtTime(0,at+length);
        pan.pan.value=e.pan;source.connect(gain).connect(pan).connect(bus);
        if(e.instrument==='lead'||e.instrument==='echo'||e.instrument==='stab')pan.connect(echo);
        own(source,[gain,pan]);source.start(at);source.stop(at+length+.005);
      }
    },
    dispose(){echo.disconnect();feedback.disconnect();tone.disconnect();wet.disconnect();bank.clear();},
  };
}
