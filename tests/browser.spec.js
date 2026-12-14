import { test, expect } from '@playwright/test';
test('paddock weather and a saved Garage look carry into wallet-free Practice',async ({page},testInfo)=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');
  const track=page.locator('#track-canvas');
  await expect(track).toHaveAttribute('data-asset-status','ready',{timeout:15000});
  await page.getByLabel('Practice conditions').selectOption('wet-day');
  await expect(track).toHaveAttribute('data-conditions','wet-day');
  const open=page.getByRole('button',{name:'Garage',exact:true});
  await open.click();
  const garage=page.getByRole('dialog',{name:'AF-01 Garage'});
  await expect(garage.locator('canvas')).toHaveAttribute('data-asset-status','ready');
  await garage.getByRole('button',{name:'Petrol',exact:true}).click();
  await garage.getByRole('button',{name:'38',exact:true}).click();
  await expect(garage.locator('canvas')).toHaveAttribute('data-look','petrol/works/38/alloy');
  await page.screenshot({path:testInfo.outputPath('garage.png')});
  await garage.getByRole('button',{name:'Apply look',exact:true}).click();
  await garage.getByRole('button',{name:'Close garage'}).click();
  await expect(open).toBeFocused();
  await page.getByRole('button',{name:'Play Practice'}).click();
  await expect(track).toHaveAttribute('data-conditions','wet-day');
  await expect(track).toHaveAttribute('data-player-look','petrol/works/38/alloy');
  await expect(track).toHaveAttribute('data-event','grid');
  await call(page,'Push');
  await expect(page.getByTestId('tyre')).toHaveText('39%');
  await expect(track).toHaveAttribute('data-event','sector');
  await page.screenshot({path:testInfo.outputPath('wet-practice.png')});
  await page.reload();
  await expect(track).toHaveAttribute('data-player-look','petrol/works/38/alloy');
  expect(errors).toEqual([]);
});

test('the production race uses the 1024-pixel shadow budget without disabling shadows',async({page})=>{
  await page.addInitScript(()=>{
    const events=window.__THREE_DEVTOOLS__=new EventTarget();
    const objects=window.renderProof=[];
    events.addEventListener('observe',e=>objects.push(e.detail));
  });
  await page.goto('/');
  await page.getByRole('button',{name:'Play Practice'}).click();
  await expect(page.locator('#track-canvas')).toHaveAttribute('data-asset-status','ready',{timeout:15000});
  await expect.poll(()=>page.evaluate(()=>{
    const canvas=document.querySelector('#track-canvas');
    const renderer=window.renderProof.find(o=>o.isWebGLRenderer&&o.domElement===canvas);
    const scene=window.renderProof.find(o=>o.isScene&&o.getObjectByName('racing-surface'));
    const sun=scene?.children.find(o=>o.isDirectionalLight&&o.castShadow);
    return [renderer?.shadowMap.enabled,sun?.shadow.map?.width,sun?.shadow.map?.height];
  })).toEqual([true,1024,1024]);
});

const mixed=['Push','Pit','Conserve','Push','Pit','Attack'];
const code={Conserve:0,Push:1,Pit:2,Attack:3,Cover:4};
async function call(page,name,gesture='click'){
  await page.locator(`[data-call="${code[name]}"]`)[gesture]();
  await page.getByRole('button',{name:'Lock call'})[gesture]();
}

test('practice is playable from landing to finishing replay', async ({page})=>{
  const errors=[]; page.on('pageerror',err=>errors.push(err.message));
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'APEX FEINT',exact:true})).toBeVisible();
  await expect(page.locator('#track-canvas')).toHaveAttribute('data-asset-status','ready',{timeout:15000});
  await page.getByRole('button',{name:'Play practice'}).click();
  await expect(page.getByText('Harbour Straight',{exact:true})).toBeVisible();
  await expect(page.locator('[data-call="3"]')).toBeHidden();
  await page.getByRole('button',{name:/Push/}).click();
  await page.getByRole('button',{name:'Lock call'}).click();
  await expect(page.getByRole('heading',{name:'Breakwater',exact:true})).toBeVisible();
  await expect(page.getByTestId('tyre')).toHaveText('39%');
  await expect(page.getByText('+32 energy',{exact:true})).toBeVisible();
  await expect(page.getByText(/Push needs 34 energy/)).toBeVisible();
  await call(page,'Pit');
  await expect(page.getByRole('heading',{name:'Lighthouse Bend',exact:true})).toBeVisible();
  await expect(page.locator('[data-call="3"]')).toBeVisible();
  await expect(page.locator('[data-call="4"]')).toBeVisible();
  await call(page,'Conserve');
  await expect(page.locator('#sector-count')).toHaveText('L2/2 · S1');
  await expect(page.getByTestId('tyre')).toHaveText('92%');
  await expect(page.locator('#energy')).toHaveText('68%');
  for(const name of mixed.slice(3))await call(page,name);
  await expect(page.getByRole('heading',{name:'Race won'})).toBeVisible();
  await expect(page.getByText('Confirmed · sector 6 of 6')).toBeVisible();
  await page.getByRole('button',{name:'Watch replay'}).click();
  await expect(page.getByText('REPLAY COMPLETE',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Exit replay'})).toBeVisible();
  await page.getByRole('button',{name:'Exit replay'}).click();
  await expect(page.getByRole('heading',{name:'Race won'})).toBeVisible();
  expect(errors).toEqual([]);
});
test('phone touch flow keeps the rules and commands accessible', async ({browser},testInfo)=>{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  await page.goto('/');
  await page.getByRole('button',{name:'How to play'}).tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button',{name:'Close',exact:true}).tap();
  await page.getByRole('button',{name:'Play practice'}).tap();
  const push=page.getByRole('button',{name:/Push/});
  await push.tap(); await expect(push).toHaveAttribute('aria-pressed','true');
  const lock=page.getByRole('button',{name:'Lock call'});
  await expect(lock).toBeInViewport(); await lock.tap();
  await expect(page.getByRole('heading',{name:'Breakwater',exact:true})).toBeVisible();
  await call(page,'Pit','tap');
  await expect(page.getByRole('heading',{name:'Lighthouse Bend',exact:true})).toBeVisible();
  await call(page,'Conserve','tap');
  await expect(page.locator('#sector-count')).toHaveText('L2/2 · S1');
  await page.screenshot({path:testInfo.outputPath('mobile-lap-two.png')});
  for(const name of mixed.slice(3))await call(page,name,'tap');
  await expect(page.getByRole('heading',{name:'Race won'})).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await page.close();
});

test('final bend keeps five calls, then debriefs and rematches on touch', async ({browser},testInfo)=>{
  const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  try {
    await page.goto('/');
    const practice=page.getByRole('button',{name:'Play Practice'});
    await expect(practice).toBeInViewport();
    await practice.tap();
    const orders=page.getByRole('group',{name:'Race call'});
    await expect(orders.getByRole('button')).toHaveCount(3);
    for(const name of mixed.slice(0,5))await call(page,name,'tap');
    await expect(orders.getByRole('button')).toHaveCount(5);
    await page.keyboard.press('6');
    const lock=page.getByRole('button',{name:'Lock call'});
    await expect(lock).toBeDisabled();
    await expect(lock).toBeInViewport();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
    await page.screenshot({path:testInfo.outputPath('mobile-final-bend.png')});
    await call(page,'Attack','tap');
    await expect(page.getByText(/Biggest swing · Lap/)).toBeVisible();
    const again=page.getByRole('button',{name:'Race again'});
    await expect(again).toBeInViewport();
    await again.tap();
    await expect(page.getByRole('heading',{name:'Harbour Straight'})).toBeFocused();
    await expect(orders.getByRole('button')).toHaveCount(3);
  } finally {await page.close();}
});

test('real-time practice traverses the whole venue and supports camera switches', async ({browser},testInfo)=>{
  test.setTimeout(120000);
  const page=await browser.newPage({viewport:{width:1366,height:768},reducedMotion:'no-preference'});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.on('requestfailed',request=>{if(request.failure()?.errorText!=='net::ERR_ABORTED')errors.push(`${request.method()} ${request.failure()?.errorText}`);});
  try {
    await page.goto('/');
    const canvas=page.locator('#track-canvas');
    await expect(canvas).toHaveAttribute('data-asset-status','ready',{timeout:15000});
    expect(Number(await canvas.getAttribute('data-spectators'))).toBeGreaterThan(300);
    const sample=()=>canvas.getAttribute('data-render-progress').then(value=>(value??'').split(',').map(Number));
    await expect.poll(async()=> (await sample())[0],{timeout:15000}).toBeGreaterThan(.03);
    await page.screenshot({path:testInfo.outputPath('exhibition.png'),timeout:10000});
    await page.getByRole('button',{name:'Play practice'}).click();
    await expect(canvas).toHaveAttribute('data-scene-camera','control');
    await page.screenshot({path:testInfo.outputPath('race-control.png'),timeout:10000});
    await page.evaluate(()=>{
      const view=document.querySelector('#track-canvas');
      window.motionSamples=[];
      new MutationObserver(()=>window.motionSamples.push(view.dataset.renderProgress.split(',').map(Number)))
        .observe(view,{attributes:true,attributeFilter:['data-render-progress']});
    });
    await page.keyboard.press('1');
    await expect(page.locator('[data-call="1"]')).toHaveAttribute('aria-pressed','true');
    const lock=page.getByRole('button',{name:'Lock call'});
    await lock.press('Enter');
    const moving=async(sector)=>{
      const inside=([a,b])=>Math.min(a,b)>(sector-1)/3+.05&&Math.max(a,b)<sector/3-.04;
      await expect.poll(async()=>(await page.evaluate(()=>window.motionSamples)).filter(inside).length,{timeout:8000}).toBeGreaterThan(1);
      await page.screenshot({path:testInfo.outputPath(`sector-${sector}.png`),timeout:10000});
      await expect(page.getByText(`Confirmed · sector ${sector} of 6`)).toBeVisible({timeout:8000});
    };
    await moving(1);
    await expect(page.getByTestId('tyre')).toHaveText('39%');
    for (const [label, mode] of [['Chase','chase'],['Trackside','trackside'],['Map','map']]){
      await page.getByRole('button',{name:label,exact:true}).click();
      await expect(canvas).toHaveAttribute('data-scene-camera',mode);
    }

    await page.screenshot({path:testInfo.outputPath('venue-map.png'),timeout:10000});
    const director=page.getByRole('button',{name:'Director',exact:true});
    await director.click();
    await expect(canvas).toHaveAttribute('data-scene-camera','control');
    for (const [index,name] of mixed.slice(1).entries()){
      await call(page,name);
      if(index===0)await expect(canvas).toHaveAttribute('data-scene-camera','chase');
      await moving(index+2);
      await expect(canvas).toHaveAttribute('data-scene-camera','control');
      if(index===0)await page.getByRole('button',{name:'Race Control',exact:true}).click();
    }
    await expect(page.getByRole('heading',{name:'Race won'})).toBeVisible();
    const [winner,runnerUp]=await sample();
    expect(winner).toBeGreaterThan(runnerUp);
    await page.screenshot({path:testInfo.outputPath('finish.png'),timeout:10000});
    expect(errors).toEqual([]);
  }finally{await page.close();}
});

test('repeating Push loses and an unpowered call restores energy', async ({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Play practice'}).click();
  await call(page,'Push');
  await expect(page.locator('#energy')).toHaveText('32%');
  await call(page,'Push');
  await expect(page.locator('#energy')).toHaveText('64%');
  const feedback=page.locator('#race-feedback');
  await expect(feedback).toHaveText('Low charge · Conserve used instead.');
  await expect(feedback).toBeVisible();
  await page.getByRole('button',{name:/Push/}).click();
  await expect(feedback).toHaveText('Low charge · Conserve used instead.');
  for(let i=0;i<4;i++)await call(page,'Push');
  await expect(page.getByRole('heading',{name:'Race lost'})).toBeVisible();
});

test('game sounds can play and mute without opting into music', async ({page})=>{
  await page.addInitScript(()=>{
    window.audioProbe={starts:0,pit:0,meter:null};
    const AC=window.AudioContext, oscillator=OscillatorNode.prototype, start=oscillator.start;
    oscillator.start=function(...args){window.audioProbe.starts++;if(this.type==='square')window.audioProbe.pit++;return start.apply(this,args);};
    const make=AC.prototype.createDynamicsCompressor;
    AC.prototype.createDynamicsCompressor=function(...args){
      const compressor=make.apply(this,args), analyser=this.createAnalyser();
      compressor.connect(analyser);window.audioProbe.meter=analyser;return compressor;
    };
    window.audioLevel=()=>{
      const a=window.audioProbe.meter;if(!a)return 0;
      const samples=new Float32Array(a.fftSize);a.getFloatTimeDomainData(samples);
      return Math.sqrt(samples.reduce((sum,n)=>sum+n*n,0)/samples.length);
    };
  });
  await page.goto('/');
  expect(await page.evaluate(()=>window.audioProbe.starts)).toBe(0);
  const sound=page.getByRole('button',{name:'Sound',exact:true});
  await sound.focus();await page.keyboard.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Sound settings'});
  const music=dialog.getByRole('button',{name:'Music',exact:true}), game=dialog.getByRole('button',{name:'Game sounds',exact:true});
  await expect(music).toBeFocused();
  await page.keyboard.press('Tab');await expect(game).toBeFocused();
  await page.keyboard.press('Space');await expect(game).toHaveAttribute('aria-pressed','true');
  await expect(music).toHaveAttribute('aria-pressed','false');
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect(sound).toBeFocused();
  await expect.poll(()=>page.evaluate(()=>window.audioLevel())).toBeGreaterThan(.003);
  await page.getByRole('button',{name:'Play practice'}).click();
  await call(page,'Pit');
  await expect.poll(()=>page.evaluate(()=>window.audioProbe.pit)).toBe(1);
  await sound.click();await game.click();await expect(game).toHaveAttribute('aria-pressed','false');
  await page.keyboard.press('1');await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'Lock call'})).toBeDisabled();
  await expect.poll(()=>page.evaluate(()=>window.audioLevel())).toBeLessThan(.0001);
  const count=await page.evaluate(()=>window.audioProbe.starts);
  await call(page,'Pit');
  expect(await page.evaluate(()=>window.audioProbe.starts)).toBe(count);
  await sound.click();await game.click();await expect(game).toHaveAttribute('aria-pressed','true');await page.keyboard.press('Escape');
  await call(page,'Pit');
  await expect.poll(()=>page.evaluate(()=>window.audioProbe.pit)).toBe(2);
});

test('a covered attack is explained, and pressure controls fit a narrow touch display',async({browser},testInfo)=>{
  const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  try{
    await page.goto('/');
    await page.getByRole('button',{name:'Play practice'}).tap();
    await call(page,'Push','tap');
    await call(page,'Conserve','tap');
    await expect(page.locator('#command')).toHaveClass(/at-pressure/);
    await expect(page.locator('[data-call="4"]')).toBeInViewport();
    await expect(page.getByRole('button',{name:'Lock call'})).toBeInViewport();
    await expect(page.locator('#track-canvas')).toHaveAttribute('data-asset-status','ready',{timeout:15000});
    await page.screenshot({path:testInfo.outputPath('mobile-pressure.png')});
    await page.evaluate(()=>{window.phaseMessages=[];new MutationObserver(()=>window.phaseMessages.push(document.querySelector('#status').textContent)).observe(document.querySelector('#status'),{childList:true});});
    await call(page,'Attack','tap');
    await expect(page.locator('#energy')).toHaveText('26%');
    expect(await page.evaluate(()=>window.phaseMessages.some(s=>s.includes('The rival covered')))).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
  }finally{await page.close();}
});

test('both unconfigured modes and their links never request a wallet automatically', async ({page})=>{
  await page.addInitScript(()=>{ window.walletRequests=0;window.ethereum={request:()=>{window.walletRequests++;throw new Error('Unprompted wallet request');}}; });
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  const dialog=page.getByRole('dialog');
  await page.goto('/');
  for(const [suffix,mode] of [['','Single Player'],['','Multiplayer'],['?race=42&mode=solo','Single Player'],['?race=42','Multiplayer']]){
    if(suffix)await page.goto('/'+suffix);else await page.getByRole('button',{name:new RegExp(mode,'i')}).click();
    await expect(dialog.getByRole('heading',{name:mode,exact:true})).toBeVisible();
    await expect(dialog.getByText(/does not have a configured Sepolia race contract/i)).toBeVisible();
    await expect(dialog.getByRole('button',{name:/connect/i})).toHaveCount(0);
    expect(await page.evaluate(()=>window.walletRequests)).toBe(0);
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
  }
  await expect(page.getByRole('button',{name:'Play Practice'})).toBeVisible();
  expect(errors).toEqual([]);
});
