require('@fhevm/hardhat-plugin');
require('@nomicfoundation/hardhat-ethers');
require('@nomicfoundation/hardhat-chai-matchers');

module.exports = {
  defaultNetwork: 'hardhat',
  networks: {
    hardhat: { chainId: 31337 },
    // Read-only by default: no funded keys, mnemonic, or remote signer configured.
    sepolia: { chainId: 11155111, url: process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com', accounts: [] },
  },
  solidity: {
    version: '0.8.27',
    settings: { viaIR: true, optimizer: { enabled: true, runs: 800 }, evmVersion: 'cancun' },
  },
  mocha: { timeout: 120000 },
};
