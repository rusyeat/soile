import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { makeSsml, validate } from "../worker/index.js";
import { chunkText } from "../shared.js";

const ORIGIN = "https://rusyeat.github.io";
const rawVoices = [
  { Locale:"kk-KZ", VoiceType:"Neural", ShortName:"kk-KZ-AigulNeural", LocalName:"Айгүл", Gender:"Female" },
  { Locale:"kk-KZ", VoiceType:"Neural", ShortName:"kk-KZ-DauletNeural", LocalName:"Дәулет", Gender:"Male" },
  { Locale:"ru-RU", VoiceType:"Neural", ShortName:"ru-RU-SvetlanaNeural", DisplayName:"Svetlana", Gender:"Female" },
  { Locale:"en-US", VoiceType:"Neural", ShortName:"en-US-JennyNeural", DisplayName:"Jenny", Gender:"Female" },
  { Locale:"kk-KZ", VoiceType:"Neural", ShortName:"kk-KZ-Test:DragonHDLatestNeural", Gender:"Female" },
  { Locale:"kk-KZ", VoiceType:"Standard", ShortName:"kk-KZ-Old" },
  { Locale:"de-DE", VoiceType:"Neural", ShortName:"de-DE-KatjaNeural" }
];
const input = () => ({ text:"Ә Ғ Қ Ң Ө Ұ Ү Һ І.\n\nБүгін 2026 жыл, +5°C! 😀", lang:"kk-KZ", voice:"kk-KZ-AigulNeural", rate:1, pitch:1, volume:100 });
function setup(t, overrides = {}) {
  const values = new Map(), calls = [];
  const env = { AZURE_KEY:"test-only-not-a-real-key", AZURE_REGION:"westeurope", AZURE_TIER:"F0", ALLOWED_ORIGIN:ORIGIN,
    LIMITS:{ get:async key => values.get(key) ?? null, put:async (key, value) => values.set(key, value) }, ...overrides };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, init });
    return url.endsWith("voices/list") ? Response.json(rawVoices) : new Response(new Uint8Array([0xff,0xfb,0x90,0x64]), { headers:{"content-type":"audio/mpeg"} });
  });
  const request = (data = input(), options = {}) => new Request("https://worker.test/api/tts", {
    method:"POST", headers:{ Origin:ORIGIN, "Content-Type":"application/json", "CF-Connecting-IP":"192.0.2.4", ...options.headers }, body:JSON.stringify(data), ...options
  });
  return { env, values, calls, request, call:(data, options) => worker.fetch(request(data, options), env) };
}
test("Kazakh, emoji, punctuation, paragraphs and whitespace survive ordered chunks", () => {
  const text = ("Ә ә Ғ ғ Қ қ Ң ң Ө ө Ұ ұ Ү ү Һ һ І і 😀 2026, +5°C!\n\n" + " ".repeat(301)).repeat(40);
  const chunks = chunkText(text, 200);
  assert.equal(chunks.join(""), text);
  assert(chunks.every(c => Array.from(c).length <= 200));
  assert(chunks.every(c => !/[\uD800-\uDBFF]$/u.test(c)));
  assert.throws(() => chunkText("қ".repeat(2001), 2000), /WORD_TOO_LONG/);
  assert.deepEqual(chunkText("", 2000), []);
});
test("12,000 code points are valid, including astral characters", () => {
  assert.equal(validate({ ...input(), text:"😀 ".repeat(6000) }).chunks.join(""), "😀 ".repeat(6000));
  assert.throws(() => validate({ ...input(), text:"a ".repeat(6001) }), /TEXT_TOO_LONG/);
  for (const text of ["x\u0000", "x\ud800", "x\ufffe"]) assert.throws(() => validate({ ...input(), text }), /INVALID_TEXT/);
});
test("SSML uses correct relative rate/pitch, absolute volume, XML escaping and paragraphs", () => {
  const ssml = makeSsml('Ә & <tag> "hi"\nІ\n\n123', { ...input(), rate:.5, pitch:1.5, volume:0 });
  assert.match(ssml, /rate="-50%" pitch="\+50%" volume="0"/);
  assert.match(ssml, /Ә &amp; &lt;tag&gt; &quot;hi&quot;<break time="350ms"\/>І<\/p><p>123/);
  assert.match(makeSsml("x", { ...input(), rate:2, pitch:.5 }), /rate="\+100%" pitch="-50%"/);
});
test("CORS permits only the Pages origin and validates preflight", async t => {
  const { env, calls } = setup(t);
  for (const origin of [null, "https://evil.test", "null", ORIGIN + ".evil.test"]) {
    const r = await worker.fetch(new Request("https://worker.test/api/voices", { headers:origin ? { Origin:origin } : {} }), env);
    assert.equal(r.status, 403); assert.equal(r.headers.get("Access-Control-Allow-Origin"), null);
  }
  const r = await worker.fetch(new Request("https://worker.test/api/tts", { method:"OPTIONS", headers:{Origin:ORIGIN, "Access-Control-Request-Method":"POST", "Access-Control-Request-Headers":"content-type"} }), env);
  assert.equal(r.status, 204); assert.equal(r.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  const bad = await worker.fetch(new Request("https://worker.test/api/tts", { method:"OPTIONS", headers:{Origin:ORIGIN, "Access-Control-Request-Method":"DELETE"} }), env);
  assert.equal(bad.status, 403); assert.equal(calls.length, 0);
});
test("voice endpoint uses the real provider response and filters language, engine and voice type", async t => {
  const { env, calls } = setup(t);
  const request = new Request("https://worker.test/api/voices", { headers:{Origin:ORIGIN} });
  const r = await worker.fetch(request, env);
  const data = await r.json(); assert.equal(data.voices.length, 4);
  assert.deepEqual(data.voices.filter(v => v.lang === "kk-KZ").map(v => v.gender), ["Female", "Male"]);
  await worker.fetch(request, env); assert.equal(calls.length, 1);
  assert.equal(calls[0].init.headers["Ocp-Apim-Subscription-Key"], env.AZURE_KEY);
});
test("valid synthesis reserves limits then sends chunks in order as MP3", async t => {
  const { call, calls, values } = setup(t);
  const text = "Қазақша сөйлем.\n\n".repeat(350);
  const r = await call({ ...input(), text });
  assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "audio/mpeg");
  const expected = chunkText(text, 2000);
  const synthCalls = calls.filter(c => c.url.endsWith("/v1")); assert.equal(synthCalls.length, expected.length);
  expected.forEach((chunk, i) => assert.equal(synthCalls[i].init.body, makeSsml(chunk, input())));
  assert.equal((await r.arrayBuffer()).byteLength, 4 * expected.length);
  assert.equal(synthCalls[0].init.headers["X-Microsoft-OutputFormat"], "audio-24khz-48kbitrate-mono-mp3");
  assert.equal(values.size, 3); assert.equal(r.headers.get("cache-control"), "no-store");
});
test("invalid voice cannot fall back to Russian or call synthesis", async t => {
  const { call, calls, values } = setup(t);
  const r = await call({ ...input(), voice:"ru-RU-SvetlanaNeural" });
  assert.equal(r.status, 400); assert.equal((await r.json()).error, "INVALID_VOICE");
  assert.equal(calls.length, 1); assert.equal(values.size, 0);
});
test("input types, empty text, settings and removed engines fail before provider requests", async t => {
  const { call, calls } = setup(t);
  for (const data of [null, [], {}, {...input(),text:"  "}, {...input(),rate:3}, {...input(),rate:"1"}, {...input(),pitch:2}, {...input(),volume:101}, {...input(),engine:"elevenlabs"}]) {
    assert.equal((await call(data)).status, 400);
  }
  assert.equal(calls.length, 0);
});
test("request size is checked for both declared and streamed bodies", async t => {
  const { env, request, calls } = setup(t);
  const oversized = request({ ...input(), text:"x".repeat(128001) });
  assert.equal((await worker.fetch(oversized, env)).status, 413);
  assert.equal((await worker.fetch(new Request("https://worker.test/api/tts", { method:"POST", headers:{Origin:ORIGIN,"Content-Type":"text/plain"},body:"x" }), env)).status, 415);
  assert.equal((await worker.fetch(new Request("https://worker.test/api/tts", { method:"POST", headers:{Origin:ORIGIN,"Content-Type":"application/json"},body:"{" }), env)).status, 400);
  assert.equal(calls.length, 0);
});
test("monthly, hourly and per-minute caps fail closed before speech", async t => {
  const { call, calls, values } = setup(t);
  values.set("month:" + new Date().toISOString().slice(0,7), "450000");
  assert.equal((await call()).status, 429); assert.equal(calls.length, 1);
  values.clear(); values.set("minute:" + Math.floor(Date.now()/60000), "18");
  const r = await call(); assert.equal(r.status, 429); assert.equal((await r.json()).error, "MINUTE_LIMIT");
  values.clear();
});
test("concurrent generations are guarded and do not lose local usage reservations", async t => {
  const { call, calls } = setup(t);
  const results = await Promise.all([call(), call()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 429]);
  assert.equal(calls.filter(c => c.url.endsWith("/v1")).length, 1);
});
test("hourly cap and stale KV reads are guarded by an isolate high-water mark", async t => {
  const { call, calls, env } = setup(t, { HOURLY_IP_LIMIT:"1" });
  let now = Date.now(); t.mock.method(Date, "now", () => now);
  assert.equal((await call()).status, 200); now += 2000;
  env.LIMITS.get = async () => null;
  const r = await call(); assert.equal(r.status, 429); assert.equal((await r.json()).error, "HOURLY_LIMIT");
  assert.equal(calls.filter(c => c.url.endsWith("/v1")).length, 1);
});
test("KV failure stops generation, and S0 cannot be configured", async t => {
  const { call, calls, env } = setup(t);
  env.LIMITS.put = async () => { throw new Error("private storage detail"); };
  const r = await call(); assert.equal(r.status, 503); assert.equal((await r.json()).error, "LIMITS_UNAVAILABLE");
  assert.equal(calls.filter(c => c.url.endsWith("/v1")).length, 0);
  env.AZURE_TIER = "S0"; assert.equal((await call()).status, 503);
});
test("Azure errors and 429 are sanitized; no key, stack or upstream body leaks", async t => {
  const { call, env } = setup(t);
  t.mock.method(globalThis, "fetch", async () => new Response("private key " + env.AZURE_KEY, {status:401}));
  let r = await call(); assert.equal(r.status, 502); assert.deepEqual(await r.json(), {error:"AZURE_ERROR"});
  t.mock.method(globalThis, "fetch", async () => new Response("secret", {status:429}));
  r = await call(); assert.equal(r.status, 429); assert.equal(r.headers.get("retry-after"), "60");
});
test("upstream timeout and client cancellation use controlled error responses", async t => {
  const { call, env, request } = setup(t);
  t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort(new DOMException("timeout", "TimeoutError")));
  t.mock.method(globalThis, "fetch", async () => { throw new DOMException("private", "AbortError"); });
  assert.equal((await call()).status, 504);
  const controller = new AbortController(); controller.abort();
  assert.equal((await worker.fetch(request(input(), { signal:controller.signal }), env)).status, 499);
});
