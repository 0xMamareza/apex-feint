import { fileURLToPath } from 'node:url';

// Imported only by the explicit local runner; no app imports or VITE mock flags.
export function rehearsalBuild(outDir, deployment) {
  const replacement=fileURLToPath(new URL('./sdk.mjs',import.meta.url)).replaceAll('\\','/');
  return {
    configFile:false, envDir:false,
    resolve:{alias:['@zama-fhe/sdk','@zama-fhe/sdk/web','@zama-fhe/sdk/chains','@zama-fhe/sdk/ethers'].map(name=>({find:new RegExp(`^${name}$`),replacement}))},
    define:Object.fromEntries(Object.entries({CONTRACT:deployment.address,RUNTIME_HASH:deployment.hash,DEPLOY_BLOCK:String(deployment.block)}).map(([key,value])=>[`import.meta.env.VITE_APEX_${key}`,JSON.stringify(value)])),
    build:{outDir,emptyOutDir:true},
  };
}
