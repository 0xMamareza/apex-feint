import { test, expect } from '@playwright/test';

test('without WebGL, Practice keeps the live map and completes and rematches', async ({browser},testInfo) => {
  const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await page.addInitScript(()=>{
      const getContext=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args){
        return /webgl/i.test(type)?null:getContext.call(this,type,...args);
      };
    });
    await page.goto('/');
    await expect(page.getByText('3D unavailable · strategy controls are still playable')).toBeVisible();
    await expect(page.getByText('REAL-TIME 3D · DEMONSTRATION',{exact:true})).toBeHidden();
    await page.getByRole('button',{name:'Play Practice'}).tap();
    await expect(page.locator('#map-line')).toHaveAttribute('d',/^M.+Z$/i);
    await expect(page.getByRole('group',{name:'Camera',includeHidden:true})).toBeHidden();
    await expect(page.getByRole('heading',{name:'Harbour Straight'})).toBeFocused();
    const marker=page.locator('#map-one');
    const grid=await marker.getAttribute('cx');
    for (const [i,call] of [1,2,0,1,2,3].entries()){
      await page.locator(`[data-call="${call}"]`).tap();
      await page.getByRole('button',{name:'Lock call'}).tap();
      await expect(page.locator('#tower-foot')).toHaveText(`Confirmed · sector ${i+1} of 6`);
      if(i===0){
        await expect(marker).not.toHaveAttribute('cx',grid);
        await page.screenshot({path:testInfo.outputPath('strategy-fallback.png')});
      }
    }
    await expect(page.getByRole('heading',{name:'Race won'})).toBeVisible();
    await page.getByRole('button',{name:'Watch replay'}).tap();
    await expect(page.locator('#phase-title')).toHaveText('REPLAY COMPLETE');
    await page.getByRole('button',{name:'Exit replay'}).tap();
    await page.getByRole('button',{name:'Race again'}).tap();
    await expect(page.locator('#tower-foot')).toHaveText('Grid · no sector recorded');
    await expect(marker).toHaveAttribute('cx',grid);
    expect(errors).toEqual([]);
  }finally{await page.close();}
});