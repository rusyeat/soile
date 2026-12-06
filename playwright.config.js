import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir:"./tests/browser", timeout:30000, fullyParallel:true, workers:3,
  reporter:[["list"]], use:{ baseURL:"http://127.0.0.1:4173", trace:"retain-on-failure" },
  projects:[
    { name:"desktop-1280", use:{ browserName:"chromium", channel:"chromium", viewport:{width:1280,height:900} } },
    { name:"mobile-375", use:{ browserName:"chromium", channel:"chromium", viewport:{width:375,height:812}, isMobile:true, hasTouch:true } },
    { name:"firefox", use:{ browserName:"firefox", viewport:{width:1280,height:900} } },
    { name:"webkit", use:{ browserName:"webkit", viewport:{width:375,height:812} } }
  ],
  webServer:{ command:"npm start", url:"http://127.0.0.1:4173", reuseExistingServer:true }
});
