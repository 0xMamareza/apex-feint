const path=require('node:path');
const chain=path.resolve(__dirname,'../../chain');
const config=require(path.join(chain,'hardhat.config.cjs'));
// Keep the pinned mock's required chain ID; only the browser test wallet uses a virtual network identity.
module.exports={...config,defaultNetwork:'hardhat',networks:{hardhat:{chainId:31337}},
  paths:{root:chain,sources:path.join(chain,'contracts'),artifacts:path.join(chain,'artifacts'),cache:path.join(chain,'cache')}};
