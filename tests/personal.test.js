import { test } from "node:test";
import assert from "node:assert/strict";
import personal, { createSession, authorized, remainingCredits } from "../personal/index.js";
const origin = "https://personal.test";
function setup(t) {
  const values = new Map(), calls = [];
  const env = { PERSONAL_PASSWORD:"test-only-private-passphrase-not-real", ELEVENLABS_API_KEY:"test-only-eleven-key-not-real", MAX_CREDITS:"10000",
    LIMITS:{get:async key => values.get(key) ?? null,put:async (key,value) => values.set(key,value)},
    ASSETS:{fetch:async () => new Response("PRIVATE_APP")}
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({url,init});
    if (url.endsWith("/subscription")) return Response.json({tier:"free",character_count:0,character_limit:10000,max_credit_limit_extension:0,can_extend_character_limit:false});
    if (url.endsWith("/models")) return Response.json([{model_id:"eleven_v3",can_do_text_to_speech:true,languages:[{language_id:"kk"},{language_id:"ru"},{language_id:"en"}]}]);
    if (url.includes("/v2/voices?")) return Response.json({voices:[{voice_id:"voice1",name:"Premade",category:"premade",labels:{gender:"male"}},{voice_id:"library1",name:"Library",category:"professional"}]});
    return new Response(new Uint8Array([0xff,0xfb,0x90,0x64]),{headers:{"content-type":"audio/mpeg"}});
  });
  const request = async (path, options = {}) => {
    const token = await createSession(env,origin);
    return new Request(origin+path,{...options,headers:{cookie:`__Host-soile-personal=${token}`,Origin:origin,...options.headers}});
  };
  const input = {engine:"elevenlabs",lang:"kk-KZ",voice:"voice1",text:"Ә ғ қ ң ө ұ ү һ і.\n\nҚазақстан 2026! 😀",rate:1,pitch:1,volume:20};
  const generate = async (data = input) => personal.fetch(await request("/api/tts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}),env);
  return {env,values,calls,request,input,generate};
}
test("personal app and every API stay private; no unauthenticated provider calls",async t=>{
  const {env,calls}=setup(t);
  for(const path of ["/api/voices","/api/tts","/config.js"]) {
    const response=await personal.fetch(new Request(origin+path),env);assert.equal(response.status,401);
  }
  const page=await personal.fetch(new Request(origin),env);assert.match(await page.text(),/Жеке құпиясөзіңізді/);assert.equal(calls.length,0);
  assert.equal(page.headers.get("X-Frame-Options"),"DENY");
});
test("session is signed, expires, binds to origin and is invalidated by password rotation",async t=>{
  const {env,request}=setup(t);const req=await request("/");assert.equal(await authorized(req,env),true);
  assert.equal(await authorized(new Request("https://other.test/",{headers:{cookie:req.headers.get("cookie")}}),env),false);
  const cookie=req.headers.get("cookie");
  assert.equal(await authorized(new Request(origin,{headers:{cookie:cookie.slice(0,-3)+"xyz"}}),env),false);
  env.PERSONAL_PASSWORD+="rotated";assert.equal(await authorized(req,env),false);
});
test("login requires same origin and produces only a secure HttpOnly cookie",async t=>{
  const {env,calls}=setup(t);
  const req=new Request(origin+"/login",{method:"POST",headers:{Origin:origin,"CF-Connecting-IP":"192.0.2.4"},body:new URLSearchParams({password:env.PERSONAL_PASSWORD})});
  const response=await personal.fetch(req,env);assert.equal(response.status,303);
  assert.match(response.headers.get("set-cookie"),/Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=28800/);
  const forbidden=await personal.fetch(new Request(origin+"/login",{method:"POST",headers:{Origin:"https://evil.test"},body:"password=x"}),env);
  assert.equal(forbidden.status,403);assert.equal(calls.length,0);
});
test("bad login is limited, logout clears the cookie, weak setup fails closed",async t=>{
  const {env,request}=setup(t);
  for(let i=0;i<5;i++) assert.equal((await personal.fetch(new Request(origin+"/login",{method:"POST",headers:{Origin:origin},body:"password=wrong"}),env)).status,401);
  assert.equal((await personal.fetch(new Request(origin+"/login",{method:"POST",headers:{Origin:origin},body:"password=wrong"}),env)).status,429);
  const logout=await personal.fetch(await request("/logout",{method:"POST"}),env);assert.match(logout.headers.get("set-cookie"),/Max-Age=0/);
  env.PERSONAL_PASSWORD="weak";assert.equal((await personal.fetch(new Request(origin),env)).status,503);
});
test("remaining credit obeys the real account, a 10k ceiling and lifetime reservations",async t=>{
  const {env,values}=setup(t);env.MAX_CREDITS="999999";values.set("personal:reserved","9999");assert.equal(await remainingCredits(env),1);
  values.clear();t.mock.method(globalThis,"fetch",async()=>Response.json({tier:"free",character_count:9990,character_limit:10000,max_credit_limit_extension:0}));assert.equal(await remainingCredits(env),10);
});
test("paid tier, enabled overages and invalid credit data prohibit synthesis",async t=>{
  const {env}=setup(t);
  for(const data of [{tier:"creator"},{tier:"free",can_extend_character_limit:true},{tier:"free",max_credit_limit_extension:100},{tier:"free",character_count:-1}]) {
    t.mock.method(globalThis,"fetch",async()=>Response.json({character_count:0,character_limit:10000,...data}));
    await assert.rejects(remainingCredits(env),/FREE_PLAN_REQUIRED|INVALID_CREDIT_RESPONSE/);
  }
});
test("only account premade voices and languages supported by v3 are returned",async t=>{
  const {env,request}=setup(t);const response=await personal.fetch(await request("/api/voices"),env);
  const data=await response.json();assert.equal(data.voices.length,3);assert(data.voices.every(v=>v.id==="voice1"&&v.engine==="elevenlabs"));assert.equal(data.remaining,10000);
});
test("Kazakh synthesis forces v3, keeps text, ignores unsupported prosody and attributes filenames",async t=>{
  const {generate,input,calls,values}=setup(t);const response=await generate();assert.equal(response.status,200);
  const tts=calls.find(c=>c.url.includes("/text-to-speech/"));assert.deepEqual(JSON.parse(tts.init.body),{text:input.text,model_id:"eleven_v3",language_code:"kk"});
  assert.match(tts.url,/output_format=mp3_44100_128/);assert.match(response.headers.get("content-disposition"),/soile-elevenlabs\.io-/);
  assert.equal(Number(values.get("personal:reserved")),input.text.length);
});
test("insufficient credits, removed/library voice and unsupported settings do not call TTS",async t=>{
  const {env,values,generate,input,calls}=setup(t);values.set("personal:reserved","10000");assert.equal((await generate()).status,429);
  values.clear();assert.equal((await generate({...input,voice:"library1"})).status,400);assert.equal((await generate({...input,rate:2})).status,400);
  assert.equal(calls.filter(c=>c.url.includes("/text-to-speech/")).length,0);
  env.LIMITS.put=async()=>{throw new Error("private");};assert.equal((await generate()).status,503);
});
test("keys and upstream errors never appear in responses",async t=>{
  const {generate,env}=setup(t);t.mock.method(globalThis,"fetch",async()=>new Response(env.ELEVENLABS_API_KEY,{status:401}));
  const response=await generate();assert.equal(response.status,502);assert.deepEqual(await response.json(),{error:"ELEVENLABS_KEY_REJECTED"});
});
test("authenticated setup diagnostics identify missing scopes without forwarding upstream messages",async t=>{
  const {env,request}=setup(t);
  t.mock.method(globalThis,"fetch",async()=>Response.json({detail:{status:"missing_permissions",message:env.ELEVENLABS_API_KEY}},{status:401}));
  const response=await personal.fetch(await request("/api/setup-status"),env);const text=await response.text();assert(!text.includes(env.ELEVENLABS_API_KEY));
  const data=JSON.parse(text);assert.equal(data.models.permission,"models_read");assert.equal(data.models.reason,"missing_permissions");assert.equal(data.models.upstreamStatus,401);
  const unauthorized=await personal.fetch(new Request(origin+"/api/setup-status"),env);assert.equal(unauthorized.status,401);
});
test("ten hourly owner requests exhaust the generation limit before provider access",async t=>{
  const {values,generate,calls}=setup(t);
  for(let i=0;i<10;i++) {
    values.set("personal:reserved","10000");assert.equal((await generate()).status,429);
  }
  const response=await generate();assert.equal(response.status,429);assert.equal((await response.json()).error,"HOURLY_LIMIT");
  assert.equal(calls.filter(c=>c.url.includes("/text-to-speech/")).length,0);
});
