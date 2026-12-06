import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import personal from "../../personal/index.js";

test("private login, verified credit display, v3 generation, attribution, playback volume and logout", async ({page}) => {
  const values=new Map(), providerCalls=[];
  const env={PERSONAL_PASSWORD:"test-only-owner-passphrase-not-real",ELEVENLABS_API_KEY:"test-only-api-key-not-real",MAX_CREDITS:"10000",
    LIMITS:{get:async key=>values.get(key)??null,put:async(key,value)=>values.set(key,value)},
    ASSETS:{fetch:async request=>{
      const name=new URL(request.url).pathname.slice(1)||"index.html";
      return new Response(await readFile(new URL("../../"+name,import.meta.url)),{headers:{"Content-Type":name.endsWith(".html")?"text/html":name.endsWith(".svg")?"image/svg+xml":"text/javascript"}});
    }}};
  const nativeFetch=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{
    providerCalls.push({url,init});
    if(url.endsWith("/subscription"))return Response.json({tier:"free",character_count:0,character_limit:10000,max_credit_limit_extension:0});
    if(url.endsWith("/models"))return Response.json([{model_id:"eleven_v3",can_do_text_to_speech:true,languages:[{language_id:"kk"},{language_id:"ru"},{language_id:"en"}]}]);
    if(url.includes("/voices?"))return Response.json({voices:[{voice_id:"premade1",name:"Personal premade",category:"premade",labels:{gender:"female"}}]});
    return new Response(await readFile(new URL("../fixtures/tone.mp3",import.meta.url)),{headers:{"Content-Type":"audio/mpeg"}});
  };
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  try {
    await page.route("https://personal.test/**",async route=>{
      const req=route.request();const headers=await req.allHeaders();const response=await personal.fetch(new Request(req.url(),{method:req.method(),headers,body:["GET","HEAD"].includes(req.method())?undefined:req.postDataBuffer()}),env);
      if(response.status===303) {
        // WebKit route.fulfill rejects redirects; Firefox bypasses the route on the
        // following redirect request. Preserve real Set-Cookie handling and make a
        // fresh client navigation. The actual 303 contract is covered in unit tests.
        const replyHeaders=new Headers(response.headers);replyHeaders.delete("location");replyHeaders.set("Content-Type","text/html");
        await route.fulfill({status:200,headers:Object.fromEntries(replyHeaders),body:'<!doctype html><meta http-equiv="refresh" content="0;url=/">'});
      } else await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });
    await page.goto("https://personal.test/");await expect(page.getByRole("heading")).toContainText("Жеке құпиясөзіңізді");expect(providerCalls).toHaveLength(0);
    test.skip(!await page.evaluate(()=>!!(window.AudioContext||window.webkitAudioContext)),"This platform's WebKit cannot run the private MP3 flow (no Web Audio API); macOS/iOS Safari remains unverified.");
    await page.locator("#password").fill(env.PERSONAL_PASSWORD);await page.getByRole("button",{name:"Кіру",exact:true}).click();
    await expect(page.locator("#txt")).toBeVisible();await page.locator("#ui").selectOption("en");
    await expect(page.locator("#personalNote")).toContainText("Personal private");await expect(page.locator("#rate")).toBeDisabled();await expect(page.locator("#pitch")).toBeDisabled();
    await expect(page.locator("#en")).toContainText("10,000");await expect(page.locator("#attribution")).toBeHidden();
    expect(providerCalls.filter(c=>c.url.includes("/text-to-speech/"))).toHaveLength(0);
    if(await page.evaluate(()=>!!(window.AudioContext||window.webkitAudioContext))) {
      const text="Ә ғ қ ң ө ұ ү һ і.\n\nЖеке қазақша сынақ.";
      await page.locator("#txt").fill(text);await page.locator("#mk").click();await expect(page.locator("#dl")).toBeVisible();
      await expect(page.locator("#attribution")).toHaveText("Generated with elevenlabs.io");await expect(page.locator("#attribution")).toBeVisible();
      await expect(page.locator("#dl")).toHaveAttribute("download",/soile-elevenlabs\.io-/);
      const call=providerCalls.find(c=>c.url.includes("/text-to-speech/"));expect(JSON.parse(call.init.body)).toEqual({text,model_id:"eleven_v3",language_code:"kk"});
      await page.locator("#vol").evaluate(e=>{e.value="30";e.dispatchEvent(new Event("input",{bubbles:true}));});
      expect(await page.locator("#au").evaluate(a=>a.volume)).toBeCloseTo(.3);
      await page.locator("#au").evaluate(a=>a.play());await expect.poll(()=>page.locator("#au").evaluate(a=>a.currentTime)).toBeGreaterThan(0);
    } else await expect(page.locator("#mk")).toBeDisabled();
    const storage=await page.evaluate(()=>localStorage.getItem("soile"));expect(storage||"").not.toContain(env.ELEVENLABS_API_KEY);
    await page.locator("#logoutForm button").click();await expect(page.locator("#password")).toBeVisible();
    await page.goto("https://personal.test/api/voices");await expect(page.locator("body")).toContainText("LOGIN_REQUIRED");expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  } finally {globalThis.fetch=nativeFetch;}
});
