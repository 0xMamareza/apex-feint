import {test,expect} from '@playwright/test';

for(const touch of [false,true])test(`soundtrack keeps playing across real Practice calls (${touch?'touch':'desktop'})`,async({browser,baseURL},testInfo)=>{
  const context=await browser.newContext(touch?{viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'no-preference'}:{viewport:{width:1366,height:850},reducedMotion:'no-preference'});
  try{
    const page=await context.newPage(), requests=[],statuses=[],errors=[];
    await context.route(url=>url.origin!==new URL(baseURL).origin,route=>route.abort());
    if(process.env.APEX_TEST_AUDIO_RELAY==='1'){
      // Some test environments replace audio fetches with empty 204s. Read the actual
      // build bytes from the same server through Playwright's Node-side HTTP client.
      await context.route(/\/assets\/medium-alert-loop[^/]*\.mp3$/,async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==new URL(baseURL).origin)return route.abort();
        const response=await context.request.get(url.href);
        expect(response.status()).toBe(200);
        const body=await response.body();
        expect(body.byteLength).toBeGreaterThan(500000);
        await route.fulfill({status:200,contentType:'audio/mpeg',body});
      });
    }
    page.on('pageerror',e=>errors.push(e.message));
    page.on('requestfailed',req=>{if(req.url().includes('medium-alert-loop'))errors.push(req.failure()?.errorText);});
    page.on('request',req=>{if(/medium-alert-loop[^/]*\.mp3$/.test(new URL(req.url()).pathname))requests.push(req.url());});
    page.on('response',res=>{if(res.url().includes('medium-alert-loop'))statuses.push({code:res.status(),headers:res.headers(),method:res.request().method()});});
    await page.addInitScript(()=>{
      const p=window.soundtrackProbe={sources:0,amp:()=>0,time:()=>0,state:()=>null};
      window.AudioContext=class extends window.AudioContext{
        constructor(){super();p.time=()=>this.currentTime;p.state=()=>this.state;}
        async decodeAudioData(bytes){p.bytes=bytes.byteLength;try{const audio=await super.decodeAudioData(bytes);p.duration=audio.duration;return audio;}catch(e){p.decodeError=String(e);throw e;}}
        createBufferSource(){
          const node=super.createBufferSource(),start=node.start.bind(node);
          node.start=(...args)=>{
            if(node.loop&&node.buffer?.duration>30){
              p.sources++;const meter=this.createAnalyser(),samples=new Float32Array(meter.fftSize);node.connect(meter);
              p.amp=()=>{meter.getFloatTimeDomainData(samples);return Math.sqrt(samples.reduce((sum,v)=>sum+v*v,0)/samples.length);};
            }
            start(...args);
          };return node;
        }
      };
    });
    const gesture=touch?'tap':'click';
    await page.goto(baseURL);
    await expect(page.locator('#track-canvas')).toHaveAttribute('data-asset-status','ready',{timeout:20000});
    await page.getByRole('button',{name:'Play Practice'})[gesture]();
    const sound=page.getByRole('button',{name:'Sound',exact:true});
    await sound[gesture]();
    const dialog=page.getByRole('dialog',{name:'Sound settings'});
    const music=dialog.getByRole('button',{name:'Music',exact:true});
    const effects=dialog.getByRole('button',{name:'Game sounds',exact:true});
    await expect(music).toHaveAttribute('aria-pressed','false');
    await expect(effects).toHaveAttribute('aria-pressed','false');
    expect(requests).toEqual([]);
    await music[gesture]();
    await expect(music).toHaveAttribute('aria-pressed','true');
    await expect(effects).toHaveAttribute('aria-pressed','false');
    await page.screenshot({path:testInfo.outputPath('sound-settings.png')});
    await dialog.getByRole('button',{name:'Close sound settings'})[gesture]();
    await page.waitForFunction(()=>window.soundtrackProbe.amp()>.015,null,{timeout:6000}).catch(async cause=>{
      throw new Error(JSON.stringify({requests,statuses,errors,...await page.evaluate(()=>{const p=window.soundtrackProbe;return {sources:p.sources,state:p.state(),time:p.time(),amp:p.amp(),bytes:p.bytes,duration:p.duration,decodeError:p.decodeError};})}),{cause});
    });
    const initial=await page.evaluate(()=>window.soundtrackProbe.time());
    for(const [call,checkpoint] of [[1,'Breakwater'],[2,'Lighthouse Bend']]){
      await page.locator(`[data-call="${call}"]`)[gesture]();
      await page.getByRole('button',{name:'Lock call'})[gesture]();
      await expect(page.locator('#phase-title')).toContainText('ON TRACK');
      await page.waitForFunction(()=>window.soundtrackProbe.amp()>.015);
      await expect(page.getByRole('heading',{name:checkpoint,exact:true})).toBeVisible({timeout:15000});
      const decision=await page.evaluate(async()=>{
        const p=window.soundtrackProbe,begin=p.time();let count=0,lastSignal=begin,maxGap=0;
        while(p.time()-begin<1.6){
          await new Promise(r=>setTimeout(r,70));
          if(p.amp()>.005){maxGap=Math.max(maxGap,p.time()-lastSignal);lastSignal=p.time();}
          count++;
        }
        return {maxGap:Math.max(maxGap,p.time()-lastSignal),readingCount:count,sources:p.sources,time:p.time()};
      });
      // The recording itself has brief percussive rests; a phase-long silence must fail.
      expect(decision.maxGap).toBeLessThan(.35);
      expect(decision.readingCount).toBeGreaterThan(5);
      expect(decision.sources).toBe(1);
      expect(decision.time).toBeGreaterThan(initial+1.6);
    }
    expect(requests).toHaveLength(1);
    expect(errors).toEqual([]);
  }finally{await context.close();}
});
