const fs = require('node:fs');
const path = require('node:path');
const artifact = require('../artifacts/contracts/ApexFeint.sol/ApexFeint.json');
const output = path.join(__dirname, '..', 'abi', 'ApexFeint.json');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(artifact.abi, null, 2) + '\n');
console.log(`Exported ${artifact.abi.length} ABI entries to ${output}`);
