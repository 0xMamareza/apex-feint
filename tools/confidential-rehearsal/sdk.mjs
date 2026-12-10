// TEST BUILD ONLY. The real client and ethers transport remain unchanged.
function bridge(method, params) {
  if (!window.__APEX_LOCAL_REHEARSAL__) throw new Error('Local rehearsal binding missing.');
  return window.__apexMockSdk(method, params);
}
export class MemoryStorage {}
export const sepolia={id:11155111};
export const web=()=>({});
export const createConfig=()=>({signer:{dispose(){}}});
export class ZamaSDK {
  relayer={fetchFheEncryptionKeyBytes:()=>bridge('prefetch',{})};
  encrypt({values,contractAddress,userAddress}) {
    return bridge('encrypt',{values:values.map(v=>Number(v.value)),contractAddress,userAddress});
  }
  decryption={
    decryptPublicValues:handles=>bridge('public',{handles}),
    decryptValues:values=>bridge('private',{values}),
  };
}
