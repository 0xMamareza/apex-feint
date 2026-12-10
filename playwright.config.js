import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'tests', testMatch:'**/*.spec.js', fullyParallel:false, workers:1, timeout:60000,
  use:{baseURL:process.env.APEX_TEST_URL??'http://127.0.0.1:4173',viewport:{width:1100,height:720},reducedMotion:'reduce',launchOptions:{executablePath:process.env.APEX_CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader']}},
  webServer:process.env.APEX_TEST_URL?undefined:{command:'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort',url:'http://127.0.0.1:4173',reuseExistingServer:false}
});
