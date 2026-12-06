import { readJson, validate } from "../worker/index.js";
import { LANGUAGES } from "../shared.js";

const encoder = new TextEncoder();
const COOKIE = "__Host-soile-personal";
const sessions = new WeakMap();
class PersonalError extends Error {
  constructor(status, code) { super(code); Object.assign(this, { status, code }); }
}
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const unb64 = text => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
async function hmacKey(env) {
  if (typeof env.PERSONAL_PASSWORD !== "string" || env.PERSONAL_PASSWORD.length < 20 || !env.LIMITS) throw new PersonalError(503, "PERSONAL_SETUP_REQUIRED");
  return crypto.subtle.importKey("raw", encoder.encode(env.PERSONAL_PASSWORD), { name:"HMAC", hash:"SHA-256" }, false, ["sign", "verify"]);
}
export async function createSession(env, origin) {
  const payload = b64(encoder.encode(JSON.stringify({ exp:Math.floor(Date.now()/1000)+28800, aud:origin, nonce:crypto.randomUUID() })));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(env), encoder.encode(payload));
  return `${payload}.${b64(signature)}`;
}
export async function authorized(request, env) {
  const key = await hmacKey(env);
  const cookie = request.headers.get("cookie")?.split(";").map(c => c.trim()).find(c => c.startsWith(COOKIE + "="))?.slice(COOKIE.length+1);
  if (!cookie || cookie.length > 2048) return false;
  try {
    const [payload, signature, extra] = cookie.split(".");
    if (extra || !payload || !signature || !await crypto.subtle.verify("HMAC", key, unb64(signature), encoder.encode(payload))) return false;
    const claims = JSON.parse(new TextDecoder().decode(unb64(payload)));
    const now = Math.floor(Date.now()/1000);
    return claims.aud === new URL(request.url).origin && Number.isInteger(claims.exp) && claims.exp > now && claims.exp <= now + 28800;
  } catch { return false; }
}
function loginPage(message = "") {
  return new Response(`<!doctype html><html lang="kk"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Söile · Жеке кіру</title><style>body{margin:0;background:#F6F4ED;color:#282922;font:18px/1.5 system-ui;padding:24px}main{max-width:440px;margin:12vh auto}h1{font-size:32px}input,button{box-sizing:border-box;font:inherit;width:100%;padding:14px;border:1px solid #DAD6C8;border-radius:10px;margin:10px 0}button{background:#C44C2D;color:white;cursor:pointer}p{overflow-wrap:anywhere}</style><main><strong>Söile · Жеке нұсқа</strong><h1>Жеке құпиясөзіңізді енгізіңіз</h1><p>Бұл нұсқа тек өзіңізге арналған. ElevenLabs API кілтін бұл өріске енгізбеңіз.</p><form action="/login" method="post"><label for="password">Söile құпиясөзі</label><input id="password" name="password" type="password" autocomplete="current-password" minlength="20" maxlength="256" required><button type="submit">Кіру</button></form><p role="status">${message}</p></main></html>`, { headers:{"Content-Type":"text/html; charset=utf-8"} });
}
async function attempt(env, ip, category = "login", limit = 5) {
  const digest = b64(await crypto.subtle.digest("SHA-256", encoder.encode(ip)));
  const key = `${category}:${Math.floor(Date.now()/3600000)}:${digest}`;
  const n = Number(await env.LIMITS.get(key) || 0);
  if (!Number.isSafeInteger(n) || n < 0 || n >= limit) throw new PersonalError(429, category === "login" ? "LOGIN_LIMIT" : "HOURLY_LIMIT");
  await env.LIMITS.put(key, String(n+1), { expirationTtl:7200 });
}
async function login(request, env) {
  const key = await hmacKey(env);
  await attempt(env, request.headers.get("CF-Connecting-IP") || "unknown");
  const reader = request.body?.getReader(); if (!reader) throw new PersonalError(400, "INVALID_LOGIN");
  let text = "", bytes = 0; const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      bytes += value.length; if (bytes > 4096) { await reader.cancel(); throw new PersonalError(413, "REQUEST_TOO_LARGE"); }
      text += decoder.decode(value, { stream:true });
    }
    text += decoder.decode();
  } finally { reader.releaseLock(); }
  const password = new URLSearchParams(text).get("password") || "";
  const expected = await crypto.subtle.sign("HMAC", key, encoder.encode("password:" + env.PERSONAL_PASSWORD));
  if (!await crypto.subtle.verify("HMAC", key, expected, encoder.encode("password:" + password))) {
    const response = loginPage("Құпиясөз сәйкес келмейді.");
    return new Response(response.body, { status:401, headers:response.headers });
  }
  const token = await createSession(env, new URL(request.url).origin);
  return new Response(null, { status:303, headers:{ Location:"/", "Set-Cookie":`${COOKIE}=${token}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800` } });
}
async function eleven(env, path, init = {}, signal, audio = false) {
  if (!env.ELEVENLABS_API_KEY) throw new PersonalError(503, "ELEVENLABS_KEY_REQUIRED");
  const timeout = AbortSignal.timeout(audio ? 90000 : 15000);
  try {
    const response = await fetch("https://api.elevenlabs.io" + path, {
      ...init, signal:AbortSignal.any([timeout, signal].filter(Boolean)),
      headers:{ "Content-Type":"application/json", ...init.headers, "xi-api-key":env.ELEVENLABS_API_KEY }
    });
    if (!response.ok) {
      let reason = "";
      const reader = response.body?.getReader();
      if (reader) {
        try {
          let raw = "", size = 0; const decoder = new TextDecoder();
          for (;;) { const {done,value}=await reader.read(); if(done)break; size+=value.length; if(size>4096){await reader.cancel();raw="";break;} raw+=decoder.decode(value,{stream:true}); }
          const candidate = JSON.parse(raw+decoder.decode())?.detail?.status;
          if (["missing_permissions","invalid_api_key","quota_exceeded","detected_unusual_activity","rate_limit_exceeded","invalid_model_id","voice_not_found","subscription_error","payment_required"].includes(candidate)) reason=candidate;
        } catch { /* Never forward arbitrary upstream messages or credentials. */ }
        finally { reader.releaseLock(); }
      }
      const code = response.status===429 ? "UPSTREAM_RATE_LIMIT" : reason==="missing_permissions" ? "ELEVENLABS_PERMISSION_REQUIRED" : response.status===401 ? "ELEVENLABS_KEY_REJECTED" : "ELEVENLABS_ERROR";
      const error = new PersonalError(response.status === 429 ? 429 : 502,code);
      error.upstreamStatus=response.status; error.reason=reason;
      throw error;
    }
    const reader = response.body?.getReader(); if (!reader) throw new PersonalError(502, "INVALID_RESPONSE");
    const parts = []; let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.length;
        if (size > (audio ? 32*1024*1024 : 2*1024*1024)) { await reader.cancel(); throw new PersonalError(502, "RESPONSE_TOO_LARGE"); }
        parts.push(value);
      }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    if (audio) {
      if (!size || !/^audio\//i.test(response.headers.get("content-type") || "")) throw new PersonalError(502, "INVALID_AUDIO");
      return bytes;
    }
    try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new PersonalError(502, "INVALID_RESPONSE"); }
  } catch (error) {
    if (error instanceof PersonalError) throw error;
    if (signal?.aborted) throw new PersonalError(499, "CANCELLED");
    throw new PersonalError(timeout.aborted ? 504 : 502, timeout.aborted ? "UPSTREAM_TIMEOUT" : "ELEVENLABS_UNAVAILABLE");
  }
}
export async function remainingCredits(env, signal) {
  const subscription = await eleven(env, "/v1/user/subscription", {}, signal);
  const extension = subscription.max_credit_limit_extension ?? subscription.max_character_limit_extension;
  if (subscription.tier !== "free" || subscription.can_extend_character_limit === true || subscription.allowed_to_extend_character_limit === true || (extension !== undefined && extension !== null && extension !== 0)) {
    throw new PersonalError(403, "FREE_PLAN_REQUIRED");
  }
  if (!Number.isSafeInteger(subscription.character_count) || subscription.character_count < 0 || !Number.isSafeInteger(subscription.character_limit)) throw new PersonalError(502, "INVALID_CREDIT_RESPONSE");
  const maximum = Math.min(10000, Math.max(1, Number(env.MAX_CREDITS) || 10000));
  const raw = await env.LIMITS.get("personal:reserved");
  if (raw !== null && !/^\d+$/.test(raw)) throw new PersonalError(503, "LIMITS_UNAVAILABLE");
  return Math.max(0, Math.min(subscription.character_limit-subscription.character_count, maximum-Number(raw || 0)));
}
async function listVoices(env, signal) {
  const [models, data] = await Promise.all([
    eleven(env, "/v1/models", {}, signal),
    eleven(env, "/v2/voices?voice_type=default&category=premade&page_size=100&include_total_count=false", {}, signal)
  ]);
  const v3 = Array.isArray(models) && models.find(model => model.model_id === "eleven_v3" && model.can_do_text_to_speech);
  if (!v3 || !Array.isArray(v3.languages) || !Array.isArray(data.voices)) throw new PersonalError(502, "V3_UNAVAILABLE");
  const langs = LANGUAGES.filter(lang => v3.languages.some(l => l.language_id === lang.slice(0,2)));
  return data.voices.filter(v => v.category === "premade" && /^[A-Za-z0-9_-]{1,100}$/.test(v.voice_id) && typeof v.name === "string")
    .flatMap(v => langs.map(lang => ({engine:"elevenlabs",id:v.voice_id,name:v.name + " · Eleven v3",lang,gender:v.labels?.gender || ""})));
}
async function setupStatus(env, signal) {
  const checks = [
    ["subscription","user_read","/v1/user/subscription"],
    ["models","models_read","/v1/models"],
    ["voices","voices_read","/v2/voices?voice_type=default&category=premade&page_size=100&include_total_count=false"]
  ];
  const results = await Promise.all(checks.map(async ([name,permission,path])=>{
    try {
      const data=await eleven(env,path,{},signal);
      const details=name==="subscription" ? {tier:data.tier,used:data.character_count,limit:data.character_limit} : name==="models" ? {v3:Array.isArray(data)&&data.some(m=>m.model_id==="eleven_v3")} : {count:Array.isArray(data.voices)?data.voices.length:0};
      return [name,{ok:true,...details}];
    } catch(error) {return [name,{ok:false,error:error instanceof PersonalError?error.code:"SERVICE_UNAVAILABLE",upstreamStatus:error.upstreamStatus||null,reason:error.reason||null,permission}];}
  }));
  return Object.fromEntries(results);
}
async function generate(request, env) {
  const input = await readJson(request);
  if (input?.engine !== "elevenlabs" || input.rate !== 1 || input.pitch !== 1) throw new PersonalError(400, "INVALID_SETTINGS");
  const options = validate({ ...input, engine:"azure", rate:1, pitch:1, volume:100 });
  await attempt(env, request.headers.get("CF-Connecting-IP") || "unknown", "generate", 10);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(240000)]);
  const voices = await listVoices(env, signal);
  if (!voices.some(v => v.id === options.voice && v.lang === options.lang)) throw new PersonalError(400, "INVALID_VOICE");
  // An owner can have only one generation in this isolate at a time. The real account
  // must be Free with overages disabled; the provider quota is the hard spending boundary.
  if (sessions.get(env.LIMITS)) throw new PersonalError(429, "GENERATION_BUSY");
  sessions.set(env.LIMITS, true);
  try {
    const needed = options.text.length;
    const remaining = await remainingCredits(env, signal);
    if (needed > remaining) throw new PersonalError(429, "CREDIT_LIMIT");
    const reserved = Number(await env.LIMITS.get("personal:reserved") || 0);
    await env.LIMITS.put("personal:reserved", String(reserved+needed));
    const parts = []; let size = 0;
    for (const text of options.chunks) {
      const bytes = await eleven(env, `/v1/text-to-speech/${encodeURIComponent(options.voice)}?output_format=mp3_44100_128`, {
        method:"POST", body:JSON.stringify({ text, model_id:"eleven_v3", language_code:options.lang.slice(0,2) })
      }, signal, true);
      size += bytes.length; if (size > 32*1024*1024) throw new PersonalError(502, "INVALID_AUDIO"); parts.push(bytes);
    }
    const result = new Uint8Array(size); let offset = 0;
    for (const bytes of parts) { result.set(bytes, offset); offset += bytes.length; }
    return new Response(result, { headers:{ "Content-Type":"audio/mpeg", "Content-Disposition":`attachment; filename="soile-elevenlabs.io-${new Date().toISOString().slice(0,10)}.mp3"` } });
  } finally { sessions.delete(env.LIMITS); }
}
export default {
  async fetch(request, env) {
    let response;
    try {
      const url = new URL(request.url), path = url.pathname;
      if (request.method === "POST" && request.headers.get("Origin") !== url.origin) throw new PersonalError(403, "ORIGIN_FORBIDDEN");
      if (path === "/login" && request.method === "POST") response = await login(request, env);
      else if (!await authorized(request, env)) {
        response = path.startsWith("/api/") || path === "/config.js" ? Response.json({ error:"LOGIN_REQUIRED" }, { status:401 }) : loginPage();
      } else if (path === "/logout" && request.method === "POST") {
        response = new Response(null, { status:303, headers:{ Location:"/", "Set-Cookie":`${COOKIE}=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` } });
      } else if (path === "/config.js" && request.method === "GET") {
        response = new Response('window.SOILE_API=location.origin;window.SOILE_ENGINE="elevenlabs";', { headers:{ "Content-Type":"text/javascript" } });
      } else if (path === "/api/voices" && request.method === "GET") {
        const [voices, remaining] = await Promise.all([listVoices(env, request.signal), remainingCredits(env, request.signal)]);
        response = Response.json({ voices, remaining });
      } else if (path === "/api/setup-status" && request.method === "GET") {
        response = Response.json(await setupStatus(env,request.signal));
      } else if (path === "/api/tts" && request.method === "POST") response = await generate(request, env);
      else if (path.startsWith("/api/")) throw new PersonalError(405, "METHOD_NOT_ALLOWED");
      else if (request.method === "GET" && ["/", "/index.html", "/app.js", "/shared.js", "/translations.js", "/icon.svg"].includes(path)) response = await env.ASSETS.fetch(request);
      else throw new PersonalError(404, "NOT_FOUND");
    } catch (error) {
      const status = error instanceof PersonalError || typeof error.code === "string" && typeof error.status === "number" ? error.status : 503;
      const code = error instanceof PersonalError || typeof error.code === "string" && typeof error.status === "number" ? error.code : "SERVICE_UNAVAILABLE";
      response = Response.json({ error:code }, { status });
    }
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store"); headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "same-origin"); headers.set("X-Frame-Options", "DENY");
    headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    return new Response(response.body, { status:response.status, headers });
  }
};
