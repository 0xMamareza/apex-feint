import { test, expect } from '@playwright/test';

const codes={Conserve:0,Push:1,Pit:2,Attack:3,Cover:4};
async function call(page,name,gesture='click'){
  await expect(page.getByRole('button',{name:'Lock call'})).toBeDisabled();
  await page.locator(`[data-call="${codes[name]}"]`)[gesture]();
  await page.getByRole('button',{name:'Lock call'})[gesture]();
  await expect.poll(async()=>await page.locator('#controls').isVisible()||await page.getByRole('region',{name:'Finish result'}).isVisible(),{timeout:10000}).toBe(true);
}
function diagnostics(page){
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.on('requestfailed',request=>{if(request.failure()?.errorText!=='net::ERR_ABORTED')errors.push(request.failure()?.errorText);});
  return errors;
}
async function notebook(page,gesture='click'){
  await page.getByRole('button',{name:'Race notebook',exact:true})[gesture]();
  await expect(page.getByRole('dialog',{name:'Race notebook'})).toBeVisible();
}

test('optional notebook plays both authored challenges, retries, persists clears and never duplicates replay history',async({page},testInfo)=>{
  const errors=diagnostics(page);
  await page.goto('/');
  await expect(page.getByRole('button',{name:'Play Practice'})).toBeVisible();
  await notebook(page);
  await expect(page.getByText('No local races yet.')).toBeVisible();
  await page.getByRole('button',{name:'Start Tyre undercut'}).click();
  await expect(page.locator('#phase-title')).toContainText('CHALLENGE 1/3');
  await expect(page.getByTestId('tyre')).toHaveText('20%');
  for(const name of ['Conserve','Conserve','Conserve'])await call(page,name);
  await expect(page.getByRole('heading',{name:'Try another call'})).toBeVisible();
  await page.getByRole('button',{name:'Retry challenge'}).click();
  await expect(page.getByTestId('tyre')).toHaveText('20%');
  for(const name of ['Pit','Conserve','Attack'])await call(page,name);
  await expect(page.getByRole('heading',{name:'Challenge cleared'})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('desktop-undercut-clear.png')});
  await page.getByRole('button',{name:'Watch replay'}).click();
  await page.getByRole('button',{name:'Exit replay'}).click();
  await notebook(page);
  await expect(page.locator('#local-races li')).toHaveCount(2);
  await page.getByRole('button',{name:'Start Lighthouse defence'}).click();
  await expect(page.locator('#energy')).toHaveText('24%');
  await expect(page.locator('#standings .entrant').first()).toContainText('LEAD');
  await expect(page.locator('[data-call="4"]')).toBeVisible();
  await call(page,'Cover');
  await expect(page.getByRole('heading',{name:'Challenge cleared'})).toBeVisible();
  await expect(page.getByText('Harbour strategist',{exact:true})).toBeVisible();
  await notebook(page);
  await expect(page.locator('#local-races li')).toHaveCount(3);
  await page.screenshot({path:testInfo.outputPath('desktop-notebook.png')});
  await page.reload();
  await notebook(page);
  await expect(page.getByText('Harbour strategist',{exact:true})).toBeVisible();
  await expect(page.locator('[data-challenge-status="cleared"]')).toHaveCount(2);
  await expect(page.locator('#local-races li')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('narrow touch with default motion can lose, retry, clear and return to unrestricted Practice',async({browser},testInfo)=>{
  const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true,isMobile:true,reducedMotion:'no-preference'});
  const errors=diagnostics(page);
  try{
    await page.goto('/');
    await expect(page.getByRole('button',{name:'Play Practice'})).toBeInViewport();
    await expect(page.locator('#track-canvas')).toHaveAttribute('data-asset-status','ready',{timeout:15000});
    await page.screenshot({path:testInfo.outputPath('mobile-landing.png')});
    await notebook(page,'tap');
    await page.getByRole('button',{name:'Start Lighthouse defence'}).tap();
    await expect(page.locator('[data-call="4"]')).toBeInViewport();
    await expect(page.getByRole('button',{name:'Lock call'})).toBeInViewport();
    await page.screenshot({path:testInfo.outputPath('mobile-defence-decision.png')});
    await call(page,'Push','tap');
    await expect(page.getByRole('heading',{name:'Try another call'})).toBeInViewport();
    await page.screenshot({path:testInfo.outputPath('mobile-defence-loss.png')});
    const retry=page.getByRole('button',{name:'Retry challenge'});
    await expect(retry).toBeInViewport();await retry.tap();
    await expect(page.locator('#energy')).toHaveText('24%');
    await call(page,'Cover','tap');
    await expect(page.getByRole('heading',{name:'Challenge cleared'})).toBeInViewport();
    await page.screenshot({path:testInfo.outputPath('mobile-defence-clear.png')});
    await notebook(page,'tap');
    await expect(page.locator('#local-races li')).toHaveCount(2);
    await page.screenshot({path:testInfo.outputPath('mobile-notebook.png')});
    await page.getByRole('button',{name:'Clear local record'}).tap();
    await expect(page.getByText('No local races yet.')).toBeVisible();
    await expect(page.locator('[data-challenge-status="cleared"]')).toHaveCount(0);
    await page.getByRole('button',{name:'Close',exact:true}).tap();
    await page.getByRole('button',{name:'APEX FEINT home'}).tap();
    await page.reload();await notebook(page,'tap');
    await expect(page.getByText('No local races yet.')).toBeVisible();
    await expect(page.locator('[data-challenge-status="cleared"]')).toHaveCount(0);
    await page.getByRole('button',{name:'Close',exact:true}).tap();
    await expect(page.getByRole('button',{name:'Garage',exact:true})).toBeEnabled();
    await page.getByRole('button',{name:'Play Practice'}).tap();
    await expect(page.locator('#mode')).toHaveText('PRACTICE');
    await expect(page.locator('#phase-title')).toContainText('CALL 1/6');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
    expect(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(false);
    expect(await page.evaluate(()=>navigator.maxTouchPoints)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  }finally{await page.close();}
});

test('keyboard Practice finish is recorded once and recent local races stay bounded',async({page})=>{
  const errors=diagnostics(page);
  await page.goto('/');
  await page.getByRole('button',{name:'Play Practice'}).focus();await page.keyboard.press('Enter');
  for(const key of ['1','3','2','1','3','4']){
    await expect(page.getByRole('button',{name:'Lock call'})).toBeDisabled();
    await page.keyboard.press(key);await page.getByRole('button',{name:'Lock call'}).press('Enter');
    await expect.poll(async()=>await page.locator('#controls').isVisible()||await page.locator('#result').isVisible()).toBe(true);
  }
  await expect(page.getByRole('heading',{name:'Race won'})).toBeFocused();
  await notebook(page);
  await expect(page.locator('#local-races li')).toHaveCount(1);
  await expect(page.locator('#local-races li')).toContainText('Practice · Won');
  await page.getByRole('button',{name:'Start Lighthouse defence'}).click();
  for(let i=0;i<9;i++){
    await call(page,'Cover');
    if(i<8)await page.getByRole('button',{name:'Retry challenge'}).click();
  }
  await notebook(page);
  await expect(page.locator('#local-races li')).toHaveCount(8);
  await page.reload();await notebook(page);
  await expect(page.locator('#local-races li')).toHaveCount(8);
  await expect(page.locator('[data-challenge-status="cleared"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'Race notebook',exact:true})).toBeFocused();
  expect(errors).toEqual([]);
});

test('landing keeps weather label and selector together at desktop and narrow widths',async({page},testInfo)=>{
  for(const viewport of [{width:1024,height:600},{width:360,height:800}]){
    await page.setViewportSize(viewport);await page.goto('/');
    const label=await page.locator('label[for="conditions"]').boundingBox(),select=await page.getByLabel('Practice conditions').boundingBox();
    expect(Math.abs(label.y+label.height/2-select.y-select.height/2)).toBeLessThan(30);
    await expect(page.getByRole('button',{name:'Play Practice'})).toBeInViewport();
    await notebook(page);
    await expect(page.getByRole('heading',{name:'Race notebook',exact:true})).toBeFocused();
    await page.screenshot({path:testInfo.outputPath(`notebook-${viewport.width}x${viewport.height}.png`)});
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button',{name:'Race notebook',exact:true})).toBeFocused();
  }
});

for(const denied of [false,true])test(`local storage ${denied?'denial':'corruption'} never blocks a real challenge`,async({page})=>{
  const errors=diagnostics(page);
  await page.addInitScript(deny=>{
    window.walletRequests=0;window.ethereum={request(){window.walletRequests++;throw Error('No wallet calls allowed');}};
    if(deny){
      const get=Storage.prototype.getItem,set=Storage.prototype.setItem;
      Storage.prototype.getItem=function(key){if(key==='apex-feint.harbour.v1')throw Error('denied');return get.call(this,key);};
      Storage.prototype.setItem=function(key,value){if(key==='apex-feint.harbour.v1')throw Error('quota');return set.call(this,key,value);};
    }else localStorage.setItem('apex-feint.harbour.v1','{broken');
  },denied);
  await page.goto('/');await notebook(page);
  await expect(page.getByText('No local races yet.')).toBeVisible();
  await page.getByRole('button',{name:'Start Lighthouse defence'}).click();
  await call(page,'Cover');
  await expect(page.getByRole('heading',{name:'Challenge cleared'})).toBeVisible();
  await notebook(page);
  await expect(page.locator('#local-races li')).toHaveCount(1);
  if(denied)await expect(page.locator('#history-storage')).toHaveText('Storage unavailable; this notebook lasts this session only.');
  expect(await page.evaluate(()=>window.walletRequests)).toBe(0);
  expect(errors).toEqual([]);
});
