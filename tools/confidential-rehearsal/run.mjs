#!/usr/bin/env node
// Explicit isolated test runner. No real wallets, external RPC, installs or shared ports.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {appendFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import http from 'node:http';
import {build} from 'vite';
import {chromium,expect} from '@playwright/test';
import {rehearsalBuild} from './build.mjs';

const repo=await fs.realpath(fileURLToPath(new URL('../..',import.meta.url)));
const arg=name=>{const i=process.argv.indexOf(name);return i<0?undefined:process.argv[i+1];};
assert(arg('--out'),'Required: --out <new evidence directory outside repo>');
const out=path.resolve(arg('--out'));
assert(!out.toLowerCase().startsWith(repo.toLowerCase()+path.sep),'Evidence must be outside repo');
await fs.mkdir(out,{recursive:false});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function sources(){
  const files=['index.html','package.json','package-lock.json','playwright.config.js','chain/contracts/ApexFeint.sol','chain/abi/ApexFeint.json'];
  async function walk(dir){for(const e of await fs.readdir(path.join(repo,dir),{withFileTypes:true})){
    const f=path.join(dir,e.name);if(e.isDirectory())await walk(f);else files.push(f);
  }}
  for(const dir of ['src','public','tests','tools/confidential-rehearsal','chain/reports'])await walk(dir);
  try {await walk('dist');}catch(e){if(e.code!=='ENOENT')throw e;}
  return Object.fromEntries(await Promise.all(files.sort().map(async f=>[f.replaceAll('\\','/'),sha(await fs.readFile(path.join(repo,f)))])));
}
const summary={network:'DISPOSABLE OFFICIAL FHE MOCK / NOT SEPOLIA',started:new Date().toISOString(),node:process.version,
  scope:'Real app + production duel client + ethers + real ApexFeint receipts. SDK replaced by the official mock for encryption and decryption. No live signatures.',
  checks:[],errors:[],warnings:[],blocked:[],receipts:[],sourceBefore:await sources()};
const save=()=>fs.writeFile(path.join(out,'summary.json'),JSON.stringify(summary,null,2));
const stage=name=>{appendFileSync(path.join(out,'progress.jsonl'),JSON.stringify({time:new Date().toISOString(),name})+'\n');console.log(name);};
function pass(name,details){summary.checks.push({name,status:'PASS',details});stage('PASS '+name);}
const pages=[];
const watchdog=setTimeout(async()=>{
  summary.status='FAIL';summary.failure='Rehearsal exceeded 150-second bound; inspect progress/bridge logs.';
  await save();process.exit(1);
},150000);
let server,browser,provider;
try {
  const chain=await fs.realpath(path.join(repo,'chain'));
  process.chdir(chain);
  process.env.HARDHAT_CONFIG=path.join(repo,'tools/confidential-rehearsal/hardhat.config.cjs');
  process.env.HARDHAT_NETWORK='hardhat';
  const require=createRequire(path.join(chain,'package.json'));
  const hre=require('hardhat');
  const {FhevmType}=require('@fhevm/hardhat-plugin');
  provider=hre.network.provider;
  assert.equal(hre.network.name,'hardhat');
  assert.equal(await provider.request({method:'eth_chainId'}),'0x7a69');
  await hre.run('test',{noCompile:true,testFiles:[path.join(repo,'tools/confidential-rehearsal/bootstrap.cjs')]});
  assert.equal(hre.fhevm.isMock,true);
  const [host,guest,outsider]=await hre.ethers.getSigners();
  const report=JSON.parse(await fs.readFile(path.join(chain,'reports/verification.json')));
  assert.equal(summary.sourceBefore['chain/contracts/ApexFeint.sol'],report.contractSHA256,'published report source mismatch');
  const buildInfo=await hre.artifacts.getBuildInfo('contracts/ApexFeint.sol:ApexFeint');
  assert.equal(buildInfo.input.sources['contracts/ApexFeint.sol'].content,await fs.readFile(path.join(chain,'contracts/ApexFeint.sol'),'utf8'),'artifact/source mismatch');
  const game=await (await hre.ethers.getContractFactory('ApexFeint')).deploy();
  await game.waitForDeployment();
  const deployed=await game.deploymentTransaction().wait();
  const address=await game.getAddress();
  const deployment={address,hash:hre.ethers.keccak256(await hre.ethers.provider.getCode(address)),block:deployed.blockNumber};
  summary.deployment={...deployment,chainId:31337,walletFacadeChainId:11155111,accounts:[host.address,guest.address],publishedReportTests:report.testsPassed};
  pass('disposable mock source and compiled artifact match published chain report',report.contractSHA256);
  process.chdir(repo);
  // Observe actual module graphs in both independent builds; no production mock switch exists.
  const modules=[];
  const observer={name:'rehearsal-module-audit',generateBundle(){modules.push(...this.getModuleIds());}};
  await build({...rehearsalBuild(path.join(out,'test-build'),deployment),root:repo,plugins:[observer],logLevel:'warn'});
  assert(modules.some(m=>m.replaceAll('\\','/').endsWith('/tools/confidential-rehearsal/sdk.mjs')));
  const normal=[];
  await build({root:repo,configFile:false,envDir:false,logLevel:'warn',build:{outDir:path.join(out,'normal-build'),emptyOutDir:true},
    plugins:[{name:'normal-module-audit',generateBundle(){normal.push(...this.getModuleIds());}}]});
  assert(!normal.some(m=>m.replaceAll('\\','/').includes('/tools/confidential-rehearsal/')),'adapter leaked into normal build');
  assert(normal.some(m=>m.replaceAll('\\','/').includes('/@zama-fhe/sdk/')),'normal SDK path absent');
  await fs.writeFile(path.join(out,'module-graphs.json'),JSON.stringify({test:modules,normal},null,2));
  pass('normal production build excludes adapter and resolves official SDK; shared dist untouched');
  const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.glb':'model/gltf-binary','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
  const root=path.join(out,'test-build');
  server=http.createServer(async(req,res)=>{try{
    const pathname=new URL(req.url,'http://localhost').pathname;
    const f=path.resolve(root,'.'+(pathname==='/'?'/index.html':decodeURIComponent(pathname)));
    assert(f.startsWith(root+path.sep));
    const bytes=await fs.readFile(f);res.writeHead(200,{'content-type':mime[path.extname(f)]??'application/octet-stream','cache-control':'no-store'});res.end(bytes);
  }catch{res.writeHead(404);res.end();}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const baseURL=`http://127.0.0.1:${server.address().port}`;summary.baseURL=baseURL;
  assert.notEqual(server.address().port,5181);
  let executablePath=arg('--chromium')??process.env.APEX_CHROMIUM_PATH;
  if(!executablePath){const base=path.join(process.env.LOCALAPPDATA,'ms-playwright');
    for(const dir of (await fs.readdir(base)).filter(n=>/^chromium-\d+$/.test(n)).sort().reverse()){
      const p=path.join(base,dir,'chrome-win64/chrome.exe');try{await fs.access(p);executablePath=p;break;}catch{}}
  }
  assert(executablePath,'Installed full Chromium required; no downloads');summary.executablePath=executablePath;
  browser=await chromium.launch({executablePath,headless:true,args:['--enable-unsafe-swiftshader','--disable-background-networking']});
  summary.browser=browser.version();
  const writes=[],inputs=[],publicProofs=[],privateReads=[],preparations=[];
  // Official mock has a mutable event cursor; serialize all bridge operations.
  let queue=Promise.resolve();
  const serial=fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p;};
  const trace=(type,name)=>appendFileSync(path.join(out,'bridge.jsonl'),JSON.stringify({time:new Date().toISOString(),type,name})+'\n');
  async function wallet(signer,label,mobile=false){
    const context=await browser.newContext({viewport:mobile?{width:360,height:800}:{width:1366,height:900},
      hasTouch:mobile,isMobile:mobile,reducedMotion:mobile?'no-preference':'reduce',serviceWorkers:'block'});
    await context.route('**/*',route=>{if(new URL(route.request().url()).origin===baseURL)return route.continue();summary.blocked.push(route.request().url());return route.abort('blockedbyclient');});
    const control={address:signer.address,reject:false,wrongChain:false};
    await context.exposeBinding('__apexRpc',async(_,request)=>{
      try{return {value:await serial(async()=>{
        const {method,params=[]}=request;trace(label,method);
        if(method==='eth_accounts'||method==='eth_requestAccounts')return [control.address];
        // Facade only: mock-utils pins the actual EVM to 31337; no remote transport exists.
        if(method==='eth_chainId')return control.wrongChain?'0x7a69':'0xaa36a7';
        if(method==='eth_getBlockByNumber'&&params[0]==='latest'&&control.delayedHead)return provider.request({method,params:[control.delayedHead,params[1]]});
        assert(['eth_chainId','eth_blockNumber','eth_getCode','eth_call','eth_estimateGas','eth_sendTransaction','eth_getTransactionByHash','eth_getTransactionReceipt','eth_getBlockByNumber','eth_getLogs','eth_getBalance','eth_getTransactionCount','eth_gasPrice','eth_maxPriorityFeePerGas'].includes(method),`Unexpected RPC ${method}`);
        if(method==='eth_sendTransaction'){
          if(control.reject){control.reject=false;throw Object.assign(new Error('Local test wallet declined'),{code:4001});}
          assert.equal(params[0].from.toLowerCase(),control.address.toLowerCase());
          assert.equal(params[0].to.toLowerCase(),address.toLowerCase());
          const parsed=game.interface.parseTransaction({data:params[0].data});
          const hash=await provider.request(request);writes.push({wallet:label,method:parsed.name,hash});return hash;
        }
        return provider.request(request);
      })};}catch(e){return {error:{message:e.message,code:e.code??-32603,data:e.data}};}
    });
    await context.exposeBinding('__apexMockSdk',(_,method,params)=>serial(async()=>{
      trace(label,'SDK '+method);
      if(method==='prefetch'){preparations.push(label);return null;}
      if(method==='encrypt'){
        assert.equal(params.contractAddress,address);assert.equal(params.userAddress.toLowerCase(),control.address.toLowerCase());
        assert.equal(params.values.length,2);
        const encrypted=await hre.fhevm.createEncryptedInput(address,control.address).add8(params.values[0]).add8(params.values[1]).encrypt();
        const handles=encrypted.handles.map(h=>hre.ethers.hexlify(h));inputs.push({wallet:label,handles});
        return {encryptedValues:handles,inputProof:hre.ethers.hexlify(encrypted.inputProof)};
      }
      if(method==='private'){
        assert.equal(control.address,signer.address);
        assert.equal(params.values.length,2);
        const values=[];
        for(const {encryptedValue,contractAddress} of params.values){
          assert.equal(contractAddress,address);
          const value=await hre.fhevm.userDecryptEuint(FhevmType.euint8,encryptedValue,address,signer);
          values.push([encryptedValue,Number(value)]);
        }
        privateReads.push({wallet:label,handles:values.map(([handle])=>handle)});
        return Object.fromEntries(values);
      }
      assert.equal(method,'public');
      const proof=await hre.fhevm.publicDecrypt(params.handles);publicProofs.push({handles:params.handles});
      return {abiEncodedClearValues:proof.abiEncodedClearValues,decryptionProof:proof.decryptionProof};
    }));
    await context.addInitScript(()=>{
      window.__APEX_LOCAL_REHEARSAL__=true;
      const listeners=new Map();
      window.ethereum={isLocalRehearsal:true,async request(request){const r=await window.__apexRpc(request);if(r.error)throw Object.assign(new Error(r.error.message),r.error);return r.value;},
        on(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},
        removeListener(name,fn){listeners.get(name)?.delete(fn);}};
      window.__apexWalletEvent=(name,values)=>{for(const fn of [...(listeners.get(name)??[])])fn(values);};
      addEventListener('DOMContentLoaded',()=>{
        const banner=document.createElement('div');banner.id='local-rehearsal-banner';banner.textContent='LOCAL FHE MOCK REHEARSAL — NOT SEPOLIA — DISPOSABLE TEST WALLETS';
        banner.style.cssText='position:fixed;top:0;left:0;right:0;z-index:9999;background:#ffd454;color:#111;text-align:center;font:12px monospace;pointer-events:none';document.body.append(banner);
      });
    });
    const page=await context.newPage();pages.push(page);page.setDefaultTimeout(20000);
    page.on('pageerror',e=>summary.errors.push({wallet:label,type:'pageerror',message:e.message}));
    page.on('console',e=>{if(e.type()==='error')summary.errors.push({wallet:label,type:'console',message:e.text()});if(e.type()==='warning')summary.warnings.push(e.text());});
    page.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED')summary.errors.push({wallet:label,type:'network',url:r.url(),error:r.failure()?.errorText});});
    await page.goto(baseURL);
    await expect(page.locator('#track-canvas')).toHaveAttribute('data-asset-status','ready',{timeout:30000});
    return {page,control,press:locator=>mobile?locator.tap():locator.click()};
  }
  const a=await wallet(host,'host'),b=await wallet(guest,'guest',true);
  const guestViewport=await b.page.evaluate(()=>({width:innerWidth,touch:navigator.maxTouchPoints>0,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches}));
  assert.deepEqual(guestViewport,{width:360,touch:true,reduced:false});
  const shot=async(page,name)=>page.screenshot({path:path.join(out,name+'.png')});
  async function connect(w,kind){await w.press(w.page.locator(kind==='solo'?'#solo':'#duel'));await w.press(w.page.locator('#wallet'));await expect(w.page.locator('#lobby')).toBeVisible();}
  async function resume(w,kind,id){await connect(w,kind);await w.page.locator('#race-id').fill(String(id));await w.press(w.page.locator('#open-race button'));await expect(w.page.locator('#race')).toBeVisible();}
  async function plan(w,values){
    await expect(w.page.locator('#controls')).toBeVisible();
    for(const [i,v] of values.entries()){await w.press(w.page.locator(`[data-slot="${i}"]`));await w.press(w.page.locator(`[data-call="${v}"]`));}
    await expect(w.page.locator('#lock')).toBeEnabled();await w.press(w.page.locator('#lock'));
  }
  const state=id=>game.getRace(id);
  async function sync(w){await w.press(w.page.getByRole('button',{name:'Sync',exact:true}));}
  async function published(w,id,window){
    await expect(w.page.getByRole('button',{name:'Verify & publish',exact:true})).toBeVisible();
    await w.press(w.page.getByRole('button',{name:'Verify & publish',exact:true}));
    await expect.poll(async()=>Number((await state(id)).phase),{timeout:45000}).toBe(window===2?3:1);
    if(w===b&&window===0){
      const skip=w.page.getByRole('button',{name:'Skip playback',exact:true});
      await expect(skip).toBeInViewport({timeout:4000});
      await expect(w.page.locator('#controls')).toBeHidden();
      const before=writes.length;
      await shot(w.page,'pvp-guest-can-skip-verified-playback');
      const start=performance.now();
      await w.press(skip);
      await expect(w.page.locator('#controls')).toBeVisible({timeout:1500});
      await expect(skip).toBeHidden();
      await expect(w.page.locator('#sector-name')).toBeFocused();
      await expect(w.page.locator('#tower-foot')).toHaveText('Confirmed · sector 2 of 6');
      assert.equal(writes.length,before);
      pass('touch skips only the verified visual playback, returns focus, and adds no write',{testDriverTapToPlanningMs:Math.round(performance.now()-start)});
    }
    if(window<2)await expect(w.page.locator('#phase-title')).toContainText(`WINDOW ${window+2}/3`,{timeout:15000});
    else await expect(w.page.locator('#result')).toBeVisible({timeout:15000});
  }
  async function classification(w,id){
    const r=await state(id),logs=await game.queryFilter(game.filters.SectorPublished(id));
    assert.equal(logs.length,3);assert.equal(Number(r.phase),3);
    const winner=Number(r.leader)===0?'Dead heat':Number(r.leader)-1===(w===a?0:1)?'Race won':'Race lost';
    await expect(w.page.locator('#result h2')).toHaveText(winner);
    const margin=Number(r.leader)===0?'Both cars finished level.':`${Number(r.leader)===1?'VEGA':'SABLE'} takes the flag · ${['even','close','clear','wide'][Number(r.gapBucket)]} margin.`;
    await expect(w.page.locator('#result .finish-margin')).toHaveText(margin);
    await expect(w.page.locator('#phase-title')).toHaveText('RACE COMPLETE');
    await expect(w.page.locator('#sector-name')).toHaveText('Lighthouse Bend');
    await expect(w.page.locator('#sector-count')).toHaveText('L2/2 · S3');
    const links=w.page.locator('#result .proof-links a');await expect(links).toHaveCount(3);
    for(let i=0;i<3;i++)assert.equal(await links.nth(i).getAttribute('href'),`https://sepolia.etherscan.io/tx/${logs[i].transactionHash}`);
    await expect(w.page.locator('#tower-foot')).toHaveText('Confirmed · sector 6 of 6');
    return {leader:Number(r.leader),gapBucket:Number(r.gapBucket),events:logs.map(l=>({sector:Number(l.args.sector),leader:Number(l.args.leader),gapBucket:Number(l.args.gapBucket),hash:l.transactionHash}))};
  }
  // Exact production chain gate is exercised, rather than replaced in the client.
  a.control.wrongChain=true;await a.page.locator('#solo').click();await a.page.locator('#wallet').click();
  await expect(a.page.locator('#feedback')).toContainText('Switch your wallet to Ethereum Sepolia');
  a.control.wrongChain=false;await a.page.locator('#wallet').click();await expect(a.page.locator('#lobby')).toBeVisible();
  pass('unchanged production client rejects the wrong chain');
  a.control.reject=true;await a.page.locator('#create-race button').click();
  await expect(a.page.locator('#feedback')).toContainText('Wallet request declined');
  assert.equal(await game.raceCount(),0n);pass('declined creation creates no race; same UI permits retry');
  assert.deepEqual(preparations,[]);

  await a.page.locator('#create-race button').click();await expect(a.page.locator('#mode')).toHaveText('SOLO');
  const soloId=Number(await game.raceCount());const soloStart=writes.length-1;
  assert.equal(inputs.length,0);assert.equal(writes.length-soloStart,1);
  await shot(a.page,'solo-entry');
  for(let w=0;w<3;w++){
    await plan(a,[[1,2],[3,0],[0,3]][w]);
    await expect.poll(async()=>Number((await state(soloId)).phase)).toBe(2);
    await expect(a.page.getByRole('button',{name:'Verify & publish',exact:true})).toBeVisible();
    assert.equal(Number((await state(soloId)).sector),w);
    await expect(a.page.locator('#controls')).toBeHidden();
    assert.equal((await game.queryFilter(game.filters.SectorPublished(soloId))).length,w);
    if(w===0)await shot(a.page,'solo-sealed-unpublished');
    await published(a,soloId,w);
    if(w===0){assert.deepEqual(preparations,[],'optional background key setup must not compete with the signed race');await a.page.reload();await a.page.locator('#wallet').click();await a.page.locator('#open-race button').click();await expect(a.page.locator('#phase-title')).toContainText('WINDOW 2/3');pass('Solo reload resumes from accepted contract history without a new write');}
  }

  summary.solo=await classification(a,soloId);assert.equal(writes.length-soloStart,7);
  pass('Solo landing to classification: seven successful writes, three proof publications',summary.solo);
  await shot(a.page,'solo-finish');await a.page.locator('#again').click();
  const pvpStart=writes.length;
  await connect(a,'duel');await a.page.locator('#rival').fill(guest.address);await a.page.locator('#create-race button').click();
  await expect(a.page.locator('#phase-title')).toContainText('INVITE');const pvpId=Number(await game.raceCount());
  await resume(b,'duel',pvpId);assert.deepEqual(preparations,[]);
  await b.press(b.page.getByRole('button',{name:'Join race',exact:true}));
  await expect.poll(async()=>Number((await state(pvpId)).phase)).toBe(1);await sync(a);
  const ownA=[[0,0],[3,0],[0,3]],ownB=[[0,0],[4,0],[0,4]];
  let delayed;
  for(let w=0;w<3;w++){
    stage('PvP window '+w);
    if(w===0)await provider.request({method:'evm_setAutomine',params:[false]});
    await plan(a,ownA[w]);stage('PvP host clicked seal '+w);
    if(w===0){
      await expect(a.page.locator('#status')).toContainText('Waiting for Sepolia inclusion');
      await expect(a.page.locator('#controls')).toBeHidden();
      assert.equal(Number((await state(pvpId)).submitted),0);assert.equal(Number((await state(pvpId)).sector),0);
      await shot(a.page,'pvp-receipt-pending');
      await provider.request({method:'evm_mine',params:[]});await provider.request({method:'evm_setAutomine',params:[true]});
      pass('actual unmined plan blocks UI progression until a real receipt');
    }
    await expect.poll(async()=>Number((await state(pvpId)).submitted)).toBe(1);
    await expect(a.page.locator('#status')).toContainText('Waiting for the other car');
    assert.equal(Number((await state(pvpId)).phase),1);assert.equal(Number((await state(pvpId)).sector),w);
    assert.equal((await game.queryFilter(game.filters.SectorPublished(pvpId))).length,w);
    await sync(b);await expect(b.page.locator('#lock')).toBeDisabled();
    await expect(b.page.locator('[data-call][aria-pressed="true"]')).toHaveCount(0);
    assert.equal(await b.page.locator('#tyre').textContent(),['68%','Locked','29%'][w]);
    if(w===0){
      await shot(a.page,'pvp-host-sealed');await shot(b.page,'pvp-guest-no-rival-intent');
      a.control.address=outsider.address;await a.page.evaluate(address=>window.__apexWalletEvent('accountsChanged',[address]),outsider.address);
      await expect(a.page.locator('#landing')).toBeVisible();
      await connect(a,'duel');await a.page.locator('#race-id').fill(String(pvpId));await a.page.locator('#open-race button').click();
      await expect(a.page.locator('#feedback')).toContainText('does not have a seat');
      a.control.address=host.address;await a.page.evaluate(address=>window.__apexWalletEvent('accountsChanged',[address]),host.address);
      await a.page.locator('#wallet').click();await a.page.locator('#open-race button').click();
      await expect(a.page.locator('#status')).toContainText('Waiting for the other car');
      pass('account change invalidates session; non-seat fails closed; original wallet reconnects sealed state');
    }
    await plan(b,ownB[w]);stage('PvP guest clicked seal '+w);await expect.poll(async()=>Number((await state(pvpId)).phase)).toBe(2);
    await expect(b.page.getByRole('button',{name:'Verify & publish',exact:true})).toBeVisible();
    await expect(b.page.getByRole('button',{name:'Skip playback',exact:true})).toBeHidden();
    await expect(b.page.locator('#controls')).toBeHidden();
    await published(b,pvpId,w);stage('PvP published '+w);
    if(w<2){await sync(a);await expect(a.page.locator('#phase-title')).toContainText(`WINDOW ${w+2}/3`);}
    if(w===0){
      const head=await provider.request({method:'eth_blockNumber',params:[]});
      delayed=[await wallet(host,'delayed-host'),await wallet(guest,'delayed-guest')];
      for(const observer of delayed){
        observer.control.delayedHead=head;
        await resume(observer,'duel',pvpId);
        await expect(observer.page.locator('#phase-title')).toContainText('WINDOW 2/3');
        await expect(observer.page.locator('#tyre')).toHaveText('Locked');
      }
      await delayed[0].page.getByRole('button',{name:'Unlock my telemetry',exact:true}).click();
      await expect(delayed[0].page.locator('#tyre')).toHaveText(/^\d+%$/);
    }
    if(w===1){
      await expect(b.page.locator('#tyre')).toHaveText('Locked');
      await expect(b.page.locator('#energy')).toHaveText('Locked');
      const unlock=b.page.getByRole('group',{name:'Your private telemetry'}).getByRole('button',{name:'Unlock my telemetry',exact:true});
      await expect(unlock).toBeInViewport();
      await expect(unlock).toHaveAccessibleDescription('Wallet signature. No gas fee.');
      await shot(b.page,'pvp-guest-telemetry-locked');
      await b.press(unlock);
      // Guest: Conserve / Conserve / Cover / Conserve from the public 68/66 start.
      await expect(b.page.locator('#tyre')).toHaveText('29%');
      await expect(b.page.locator('#energy')).toHaveText('100%');
      await expect(unlock).toBeHidden();
      await expect(a.page.locator('#tyre')).toHaveText('Locked');
      assert.equal(writes.length-pvpStart,8);
      assert.deepEqual(privateReads.map(read=>read.wallet),['delayed-host','guest']);
      for(const handle of privateReads[1].handles){
        await assert.rejects(()=>hre.fhevm.userDecryptEuint(FhevmType.euint8,handle,address,host));
        await assert.rejects(()=>hre.fhevm.publicDecrypt([handle]));
      }
      await shot(b.page,'pvp-guest-own-telemetry');
      pass('guest unlocks own verified end-of-window telemetry without a game write; peer and public decrypt rejected');
    }
  }
  await expect(a.page.locator('#result')).toBeVisible();
  summary.pvp={host:await classification(a,pvpId),guest:await classification(b,pvpId)};
  await expect(b.page.locator('#tyre')).toHaveText('—');
  await expect(b.page.locator('#energy')).toHaveText('—');
  await expect(b.page.getByRole('button',{name:'Unlock my telemetry',exact:true})).toBeHidden();
  for(const [i,observer] of delayed.entries()){
    await expect(observer.page.locator('#tower-foot')).toHaveText('Confirmed · sector 2 of 6');
    await expect(observer.page.locator('#tyre')).toHaveText(i===0?/^\d+%$/: 'Locked');
    observer.control.delayedHead=null;
    await sync(observer);
    await expect(observer.page.locator('#result')).toBeVisible();
    const original=i===0?a:b;
    await expect(observer.page.locator('#result h2')).toHaveText(await original.page.locator('#result h2').textContent());
    await expect(observer.page.locator('#result .finish-margin')).toHaveText(await original.page.locator('#result .finish-margin').textContent());
    const masked=async()=>{
      await expect(observer.page.locator('#tyre')).toHaveText('—',{timeout:1500});
      await expect(observer.page.locator('#energy')).toHaveText('—',{timeout:1500});
      await expect(observer.page.getByRole('button',{name:'Unlock my telemetry',exact:true})).toBeHidden();
    };
    await masked();
    await observer.page.locator('#watch').click();
    await expect(observer.page.locator('#exit-replay')).toBeVisible();
    await masked();
    await shot(observer.page,`pvp-delayed-${i?'locked':'unlocked'}-replay-masked`);
    await observer.page.locator('#exit-replay').click();
    await expect(observer.page.locator('#result')).toBeVisible();
    await masked();
    await observer.page.context().close();
  }
  pass('two-publication catch-up clears locked and unlocked telemetry on finish and replay with no extra write');
  assert.equal(writes.length-pvpStart,11);pass('two-context PvP landing to matching classifications: eleven successful writes',summary.pvp);
  await shot(a.page,'pvp-host-finish');await shot(b.page,'pvp-guest-finish');
  pass('guest completed PvP using touch controls at 360 CSS pixels and default motion',guestViewport);
  await b.press(b.page.locator('#watch'));
  for(let w=1;w<=3;w++){
    await expect(b.page.locator('#phase-title')).toHaveText(`REPLAY · WINDOW ${w}/3`,{timeout:12000});
    await expect(b.page.locator('#controls')).toBeHidden();
    await shot(b.page,`pvp-guest-replay-window-${w}`);
  }
  await expect(b.page.locator('#phase-title')).toHaveText('REPLAY COMPLETE',{timeout:12000});
  await expect(b.page.locator('#tower-foot')).toHaveText('Confirmed · sector 6 of 6');
  await expect(b.page.locator('#sector-count')).toHaveText('L2/2 · S3');
  await shot(b.page,'pvp-guest-replay-complete');
  await b.press(b.page.locator('#exit-replay'));
  assert.deepEqual(await classification(b,pvpId),summary.pvp.guest);
  assert.equal(writes.length-pvpStart,11);
  pass('touch replay plays three confirmed windows and returns to the same finish without a write');
  // Verify public ACL on every submitted input; do not debugger-decrypt anyone's plan.
  for(const input of inputs)for(const handle of input.handles)await assert.rejects(()=>hre.fhevm.publicDecrypt([handle]));
  pass('submitted encrypted inputs cannot use public decryption; peer UI shows no rival calls or reserves');
  for(const write of writes){
    const receipt=await hre.ethers.provider.getTransactionReceipt(write.hash);assert.equal(receipt.status,1);
    const tx=await hre.ethers.provider.getTransaction(write.hash);assert.equal(tx.to,address);
    summary.receipts.push({...write,receipt:receipt.toJSON()});
  }
  assert.equal(summary.receipts.length,18);assert.equal(publicProofs.length,6);
  assert.deepEqual(preparations,[]);
  pass('no optional background key requests in either mode, including resume and catch-up');
  pass('all eighteen accepted game receipts read back; cadence agrees with published report 7/11');
  assert.deepEqual(summary.errors,[],'browser diagnostics');assert.deepEqual(summary.blocked,[],'no external browser request allowed');
  summary.sourceAfter=await sources();assert.deepEqual(summary.sourceAfter,summary.sourceBefore,'source changed during run');
  pass('frozen source identity unchanged; no browser errors or attempted external requests');
  summary.notTested=['Real Sepolia RPC/FHE services and timing','Real wallets, user signatures and mobile wallets','Official browser SDK private decryption and authorization UX','Physical devices and iOS Safari'];
  summary.status='PASS';
} catch(e){
  summary.status='FAIL';summary.failure=e.stack;console.error(e);process.exitCode=1;
  for(const [i,page] of pages.entries()){
    await page.screenshot({path:path.join(out,`failure-${i}.png`),timeout:5000}).catch(()=>{});
    summary[`failurePage${i}`]=await page.locator('body').innerText({timeout:5000}).catch(()=>'(unavailable)');
  }
  await save();
}
finally {
  await save();
  await browser?.close();
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  if(provider)await provider.request({method:'evm_setAutomine',params:[true]}).catch(()=>{});
  summary.finished=new Date().toISOString();summary.resourcesStopped=true;await save();clearTimeout(watchdog);
}
