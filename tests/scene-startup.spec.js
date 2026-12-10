import { test, expect } from '@playwright/test';

for (const outcome of ['ready', 'rejected', 'stalled', 'unsupported', 'late-model', 'missing-model']) {
  test(`shader warm-up: ${outcome} keeps Practice playable`, async ({page}) => {
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(outcome=>{
      const state=window.warmupProbe={calls:0};
      const events=window.__THREE_DEVTOOLS__=new EventTarget();
      events.addEventListener('observe',({detail:renderer})=>{
        if(!renderer.isWebGLRenderer||renderer.domElement.id!=='track-canvas')return;
        const has=renderer.extensions.has;
        renderer.extensions.has=name=>name==='KHR_parallel_shader_compile'?outcome!=='unsupported':has(name);
        const render=renderer.render;
        renderer.render=function(scene,camera){
          if(!this.getRenderTarget()&&scene.getObjectByName('racing-surface'))state.firstDraw??=performance.now();
          return render.call(this,scene,camera);
        };
        renderer.compileAsync=()=>{
          state.calls++;
          state.compileStart=performance.now();
          state.drawnBefore=state.firstDraw!==undefined;
          state.carLook=renderer.domElement.dataset.playerLook;
          return new Promise((resolve,reject)=>{
            state.finish=()=>outcome==='rejected'?reject(new Error('test compile rejection')):resolve();
          });
        };
      });
    },outcome);
    let releaseModel;
    if(outcome==='late-model'){
      const hold=new Promise(resolve=>{ releaseModel=resolve; });
      await page.route('**/assets/af-01.glb',async route=>{await hold;await route.continue();});
    }
    if(outcome==='missing-model')await page.route('**/assets/af-01.glb',route=>route.fulfill({status:404,body:''}));
    await page.goto('/');
    const shouldCompile=['ready','rejected','stalled'].includes(outcome);
    if(shouldCompile){
      await expect.poll(()=>page.evaluate(()=>window.warmupProbe.calls)).toBe(1);
      expect(await page.evaluate(()=>{
        const {drawnBefore,carLook}=window.warmupProbe;
        return {drawnBefore,carLook};
      })).toEqual({drawnBefore:false,carLook:'cobalt/works/07/alloy'});
      if(outcome!=='stalled'){
        const stayedBlocked=await page.evaluate(()=>new Promise(resolve=>{
          requestAnimationFrame(()=>requestAnimationFrame(()=>{
            resolve(window.warmupProbe.firstDraw===undefined);
            window.warmupProbe.finish();
          }));
        }));
        expect(stayedBlocked).toBe(true);
      }
    }
    const track=page.locator('#track-canvas');
    if(outcome==='late-model'){
      try {
        await expect(track).toHaveAttribute('data-draw-calls',/^[1-9]\d*$/,{timeout:10000});
        await expect(track).toHaveAttribute('data-asset-status','loading');
      }finally{releaseModel();}
    }
    await expect(track).toHaveAttribute('data-asset-status',outcome==='missing-model'?'error':'ready',{timeout:15000});
    await expect(track).toHaveAttribute('data-draw-calls',/^[1-9]\d*$/,{timeout:15000});
    if(outcome==='stalled'){
      const wait=await page.evaluate(()=>window.warmupProbe.firstDraw-window.warmupProbe.compileStart);
      expect(wait).toBeLessThan(3500); // 2.5 s app budget plus scheduling headroom.
    }
    await page.getByRole('button',{name:'Play Practice'}).click();
    await page.locator('[data-call="1"]').click();
    await page.getByRole('button',{name:'Lock call'}).click();
    await expect(page.locator('#sector-name')).toHaveText('Breakwater');
    await expect(track).toHaveAttribute('data-scene-mode','race');
    expect(await page.evaluate(()=>window.warmupProbe.calls)).toBe(shouldCompile?1:0);
    expect(errors).toEqual([]);
  });
}