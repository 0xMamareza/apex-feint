import { createServer } from 'vite';
import path from 'node:path';
import {tmpdir} from 'node:os';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const server = await createServer({ configFile: false, root, cacheDir: path.join(tmpdir(),'apex-scene-vite'), optimizeDeps: { include: ['three', 'three/addons/loaders/GLTFLoader.js', 'three/addons/environments/RoomEnvironment.js', 'three/addons/utils/BufferGeometryUtils.js'] }, server: { host: '127.0.0.1', port: 5179, strictPort: true }, logLevel: 'warn' });
await server.listen();
console.log('APEX isolated renderer: http://127.0.0.1:5179/tools/art/preview.html');
