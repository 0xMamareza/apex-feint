import { BrowserProvider, Contract, ZeroAddress, getAddress, isAddress, keccak256 } from 'ethers';
import abi from '../chain/abi/ApexFeint.json';
import { validPlan, CALL_COUNT, WINDOW_COUNT } from './rules.js';
import { canDo, decodeHistory, isHandle, phase, raceKind, resultCode } from './duel-state.js';

const CHAIN = 11155111;
// Either lock may settle both sectors even if both wallet prompts began before the first receipt.
const PLAN_GAS_LIMIT = 6_000_000n; // Local mock headroom; validate against the live deployment.
const env = import.meta.env;
export const deployment = (()=>{
  const address=env.VITE_APEX_CONTRACT?.trim(), hash=env.VITE_APEX_RUNTIME_HASH?.trim(), block=Number(env.VITE_APEX_DEPLOY_BLOCK);
  return address&&isAddress(address)&&address.toLowerCase()!==ZeroAddress&&/^0x[0-9a-f]{64}$/i.test(hash??'')&&Number.isSafeInteger(block)&&block>0 ? {address:getAddress(address),hash:hash.toLowerCase(),block} : null;
})();
const opts=signal=>({signal,timeout:60000});
function proofHex(value){if(typeof value!=='string'||!/^0x(?:[\da-f]{2})+$/i.test(value))throw new Error('Zama did not return valid proof bytes.');return value;}
export function errorMessage(err){
  if(err?.code==='ACTION_REJECTED'||err?.code===4001)return 'Wallet request declined. No new action was confirmed.';
  if(err?.code==='TRANSACTION_REPLACED')return 'Transaction changed in your wallet. Sync the race before attempting any action.';
  if(err?.code==='TIMEOUT')return 'Still waiting for confirmation. Check the transaction in your wallet and sync before retrying.';
  if(err?.code==='CALL_EXCEPTION'){
    const name=err.revert?.name;
    if(name==='UnknownRace')return 'That race ID does not exist on this deployment.';
    if(name==='NotOpponent'||name==='NotPlayer')return 'This wallet does not have a seat in the race.';
    return 'The contract rejected the action. Sync the current race state before retrying.';
  }
  if(err?.code==='NETWORK_ERROR'||err?.code==='SERVER_ERROR'||err?.code==='UNKNOWN_ERROR')return 'Wallet, RPC or relayer could not complete the request. Sync and check your wallet before retrying.';
  // Avoid surfacing raw SDK/RPC payloads, which can include addresses or input details.
  return err?.name==='Error'&&err.message&&err.message.length<180&&!/0x[0-9a-f]{24}/i.test(err.message)?err.message:'Request could not be completed. Check your wallet and try syncing again.';
}
export async function connectDuel(ethereum,onInvalidate){
  if(!deployment)throw new Error('No verified Sepolia deployment is configured.');
  if(!ethereum?.request)throw new Error('Open this site in a browser with an Ethereum wallet.');
  const accounts=await ethereum.request({method:'eth_requestAccounts'});
  if(!accounts?.length)throw new Error('No Ethereum account selected.');
  const network=await ethereum.request({method:'eth_chainId'});
  if(Number(network)!==CHAIN)throw new Error('Switch your wallet to Ethereum Sepolia, then connect again.');
  const provider=new BrowserProvider(ethereum);
  const address=getAddress(accounts[0]);
  const wallet=await provider.getSigner(address);
  const code=await provider.getCode(deployment.address);
  if(code==='0x'||keccak256(code)!==deployment.hash)throw new Error('The configured Sepolia contract does not match the reviewed runtime hash.');
  const contract=new Contract(deployment.address,abi,wallet);
  const protocol=await contract.confidentialProtocolId();
  if(protocol<=0n)throw new Error('The configured contract has no Zama protocol ID.');
  const [calls,windows]=await Promise.all([contract.CALL_COUNT(),contract.WINDOW_COUNT()]);
  if(calls!==BigInt(CALL_COUNT)||windows!==BigInt(WINDOW_COUNT))throw new Error('The configured contract uses a different race format.');
  let alive=true, sdkPromise, sdkSigner, activeTx;
  const shutdown=new AbortController();
  const invalid=()=>{dispose(); onInvalidate();};
  ethereum.on?.('accountsChanged',invalid); ethereum.on?.('chainChanged',invalid); ethereum.on?.('disconnect',invalid);
  function dispose(){
    if(!alive)return;
    alive=false;shutdown.abort();sdkSigner?.dispose?.();
    for(const n of ['accountsChanged','chainChanged','disconnect'])ethereum.removeListener?.(n,invalid);
  }
  async function check(){
    if(!alive)throw new Error('Wallet session ended. Reconnect in the paddock.');
    const [chain,list]=await Promise.all([ethereum.request({method:'eth_chainId'}),ethereum.request({method:'eth_accounts'})]);
    if(!alive||Number(chain)!==CHAIN||list?.[0]?.toLowerCase()!==address.toLowerCase())throw new Error('Wallet account or network changed. Reconnect in the paddock.');
  }
  async function sdk(){
    if(!sdkPromise)sdkPromise=(async()=>{
      const [{ZamaSDK,MemoryStorage},{web},{sepolia},{createConfig}]=await Promise.all([import('@zama-fhe/sdk'),import('@zama-fhe/sdk/web'),import('@zama-fhe/sdk/chains'),import('@zama-fhe/sdk/ethers')]);
      await check();
      const config=createConfig({chains:[sepolia],ethereum,provider,storage:new MemoryStorage(),relayers:{[CHAIN]:web({timeout:60000})}});
      sdkSigner=config.signer;
      return new ZamaSDK(config);
    })().catch(err=>{sdkPromise=null;throw err;});
    return sdkPromise;
  }
  function pending(){return activeTx?.hash??null;}
  async function receiptFor(tx){
    activeTx=tx;
    try {const receipt=await tx.wait(1,90000); if(!receipt)throw new Error('Confirmation missing. Verify in your wallet before retrying.');return receipt;}
    finally {if(await provider.getTransactionReceipt(tx.hash).catch(()=>null))activeTx=null;}
  }
  async function send(method,args,onTx,onStage){
    await check();
    if(activeTx){if(await provider.getTransactionReceipt(activeTx.hash)){activeTx=null;}else throw new Error('A previous transaction is still pending. Check your wallet before sending again.');}
    onStage?.('wallet');
    const tx=await contract[method](...args);
    onTx?.(tx.hash);onStage?.('receipt');
    const receipt=await receiptFor(tx);await check();return receipt;
  }
  const createdTopic=contract.interface.getEvent('RaceCreated').topicHash;
  const logTopics=(name,raceId)=>[contract.interface.getEvent(name).topicHash,`0x${raceId.toString(16).padStart(64,'0')}`];
  async function eventRange(name,raceId,start,end,stopFirst=false){
    const logs=[];
    for(let fromBlock=start;fromBlock<=end;){
      if(!alive)throw new Error('Wallet session closed.');
      const toBlock=Math.min(end,fromBlock+1999);
      logs.push(...await provider.getLogs({address:deployment.address,topics:logTopics(name,raceId),fromBlock,toBlock}));
      if(stopFirst&&logs.length)return logs;
      fromBlock=toBlock+1;
    }
    return logs;
  }
  const births=new Map();
  async function read(raceId,old){
    await check();
    const pendingTx=activeTx;
    const [block,receipt]=await Promise.all([provider.getBlock('latest'),pendingTx?provider.getTransactionReceipt(pendingTx.hash).catch(()=>null):null]);
    if(receipt&&activeTx===pendingTx)activeTx=null;
    if(!block||block.number<deployment.block)throw new Error('Sepolia RPC is behind the configured deployment.');
    const r=await contract.getRace(raceId,{blockTag:block.number});
    const seat=r.host===address?0:r.opponent===address?1:-1;
    if(seat<0)throw new Error('This wallet does not have a seat in this race.');
    const state={host:r.host,opponent:r.opponent,phase:Number(r.phase),sector:Number(r.sector),submitted:Number(r.submitted),deadline:Number(r.deadline),leader:Number(r.leader),gapBucket:Number(r.gapBucket),handle:r.resultHandle};
    const count=state.phase===phase.finished?WINDOW_COUNT:state.sector;
    let events=[];
    if(count){
      if(old?.count===count&&old.state.leader===state.leader&&old.state.gapBucket===state.gapBucket&&old.blockNumber<=block.number&&await provider.getBlock(old.blockNumber).then(b=>b?.hash===old.blockHash)){
        events=old.events;
      }else{
        if(!births.has(raceId)){
          const [creation]=await eventRange('RaceCreated',raceId,deployment.block,block.number,true);
          if(!creation)throw new Error('The race creation log is not yet available from this RPC.');
          births.set(raceId,creation.blockNumber);
        }
        const logs=await eventRange('SectorPublished',raceId,births.get(raceId),block.number);
        events=logs.map(log=>{
          const {args:a}=contract.interface.parseLog(log);
          return {sector:Number(a.sector),leader:Number(a.leader),gapBucket:Number(a.gapBucket),finished:a.finished,tx:log.transactionHash};
        });
      }
    }
    const results=decodeHistory(state,events);
    await check();
    return {raceId,seat,kind:raceKind(r.opponent),state,actions:canDo(state,seat,block.timestamp),chainTime:block.timestamp,blockNumber:block.number,blockHash:block.hash,count,events,results};
  }
  async function create(opponent,onTx){
    if(!isAddress(opponent)||getAddress(opponent)===address||getAddress(opponent)===ZeroAddress)throw new Error('Enter a different, nonzero Ethereum wallet address for your rival.');
    return created(await send('createRace',[getAddress(opponent)],onTx),getAddress(opponent));
  }
  async function createSolo(onTx){
    return created(await send('createSoloRace',[],onTx),ZeroAddress);
  }
  function created(receipt,expectedOpponent){
    const log=receipt.logs.find(l=>l.address===deployment.address&&l.topics[0]===createdTopic);
    if(!log)throw new Error('The transaction did not return a confirmed race ID.');
    const {args}=contract.interface.parseLog(log);
    if(args.host!==address||args.opponent!==expectedOpponent)throw new Error('The confirmed receipt does not match the requested race.');
    births.set(args.raceId,receipt.blockNumber);return args.raceId;
  }
  async function action(name,snapshot,plan,onTx,onStage){
    await check();
    const {state:before,raceId}=snapshot;
    const current=await read(raceId,snapshot);
    if(!current.actions.includes(name)||current.state.sector!==before.sector)throw new Error('The race changed. Sync before choosing your next action.');
    const sector=current.state.sector;
    if(name==='submit'){
      if(!validPlan(plan,sector))throw new Error('Choose both calls for this plan.');
      onStage?.('encrypt');
      const {encryptedValues,inputProof}=await (await sdk()).encrypt({values:plan.map(value=>({type:'euint8',value:BigInt(value)})),contractAddress:deployment.address,userAddress:address},opts(shutdown.signal));
      if(encryptedValues.length!==2||!encryptedValues.every(isHandle))throw new Error('Zama did not return two encrypted calls.');
      return send('submitPlan',[raceId,sector,...encryptedValues,proofHex(inputProof),{gasLimit:PLAN_GAS_LIMIT}],onTx,onStage);
    }
    if(name==='publish'){
      if(!isHandle(current.state.handle))throw new Error('No public result handle is available yet.');
      onStage?.('proof');
      const {abiEncodedClearValues,decryptionProof}=await (await sdk()).decryption.decryptPublicValues([current.state.handle],opts(shutdown.signal));
      // Another seat can publish while the proof request is pending.
      const fresh=await read(raceId,current);
      if(fresh.state.phase!==phase.reveal||fresh.state.sector!==sector||fresh.state.handle!==current.state.handle)throw new Error('The result changed while fetching its proof. Sync before publishing.');
      return send('publishResult',[raceId,sector,resultCode(abiEncodedClearValues),proofHex(decryptionProof)],onTx,onStage);
    }
    if(name==='join')return send('joinRace',[raceId],onTx,onStage);
    if(name==='abort')return send('abortRace',[raceId],onTx,onStage);
    throw new Error('Unknown race action.');
  }
  async function telemetry(snapshot){
    await check();
    const [tire,energy]=await contract.getOwnResources(snapshot.raceId,{blockTag:snapshot.blockNumber});
    if(!isHandle(tire)||!isHandle(energy))throw new Error('Private telemetry is not ready.');
    const values=await (await sdk()).decryption.decryptValues([tire,energy].map(encryptedValue=>({encryptedValue,contractAddress:deployment.address})),opts(shutdown.signal));
    await check();
    const nums=[tire,energy].map(h=>Number(values[h]??values[h.toLowerCase()]));
    if(!nums.every(n=>Number.isInteger(n)&&n>=0&&n<=100))throw new Error('Private telemetry data did not match the race.');
    return {tyre:nums[0],energy:nums[1]};
  }
  return {address,read,create,createSolo,action,telemetry,dispose,pending};
}
