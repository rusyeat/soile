import { chunkText, LANGUAGES, TEXT_LIMIT } from "../shared.js";

const MAX_BODY = 128000;
const voiceCache = new WeakMap();
const queues = new WeakMap();
const localCounts = new WeakMap();
class ApiError extends Error {
  constructor(status, code, retryAfter) { super(code); Object.assign(this, { status, code, retryAfter }); }
}
export const escapeXml = s => s.replace(/[<>&"']/g, c => ({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"}[c]));
export function makeSsml(text, options) {
  const { lang, voice, rate, pitch, volume } = options;
  const change = n => `${n >= 1 ? "+" : ""}${Math.round((n - 1) * 100)}%`;
  const paragraphs = text.split(/(?:\r\n|\r|\n){2,}/u).map(p =>
    `<p>${escapeXml(p).replace(/\r\n|\r|\n/g, '<break time="350ms"/>')}</p>`).join("");
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${escapeXml(voice)}"><prosody rate="${change(rate)}" pitch="${change(pitch)}" volume="${volume}">${paragraphs}</prosody></voice></speak>`;
}

export async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) throw new ApiError(415, "JSON_REQUIRED");
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || +length > MAX_BODY)) throw new ApiError(413, "REQUEST_TOO_LARGE");
  if (!request.body) throw new ApiError(400, "INVALID_JSON");
  const reader = request.body.getReader();
  const chunks = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); throw new ApiError(413, "REQUEST_TOO_LARGE"); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(400, "INVALID_JSON"); }
  finally { reader.releaseLock(); }
}

export function validate(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ApiError(400, "INVALID_INPUT");
  const { text, lang, voice, rate = 1, pitch = 1, volume = 100 } = input;
  if (typeof text !== "string" || !text.trim()) throw new ApiError(400, "EMPTY_TEXT");
  if (Array.from(text).length > TEXT_LIMIT) throw new ApiError(400, "TEXT_TOO_LONG");
  // XML 1.0 excludes controls and lone UTF-16 surrogates; do not silently replace them.
  if (/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(text)) throw new ApiError(400, "INVALID_TEXT");
  if (!LANGUAGES.includes(lang) || typeof voice !== "string" || voice.length > 160) throw new ApiError(400, "INVALID_VOICE");
  if (input.engine && input.engine !== "azure") throw new ApiError(400, "INVALID_ENGINE");
  for (const [v, min, max] of [[rate, .5, 2], [pitch, .5, 1.5], [volume, 0, 100]]) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new ApiError(400, "INVALID_SETTINGS");
  }
  let chunks;
  try { chunks = chunkText(text, 2000); } catch { throw new ApiError(400, "WORD_TOO_LONG"); }
  return { text, lang, voice, rate, pitch, volume, chunks };
}

function configuration(env) {
  if (!env.AZURE_KEY || !/^[a-z][a-z0-9]{2,40}$/.test(env.AZURE_REGION || "") || env.AZURE_TIER !== "F0" || !env.LIMITS) {
    throw new ApiError(503, "NOT_CONFIGURED");
  }
  return `https://${env.AZURE_REGION}.tts.speech.microsoft.com`;
}

async function upstream(env, path, init, signal, read = response => response) {
  const base = configuration(env);
  const timeout = AbortSignal.timeout(25000);
  try {
    const response = await fetch(base + path, {
      ...init, signal: AbortSignal.any([timeout, signal].filter(Boolean)),
      headers: { ...init.headers, "Ocp-Apim-Subscription-Key": env.AZURE_KEY }
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429) throw new ApiError(429, "UPSTREAM_RATE_LIMIT", 60);
      throw new ApiError(502, "AZURE_ERROR");
    }
    return await read(response);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (signal?.aborted) throw new ApiError(499, "CANCELLED");
    throw new ApiError(timeout.aborted ? 504 : 502, timeout.aborted ? "UPSTREAM_TIMEOUT" : "AZURE_UNAVAILABLE");
  }
}

async function voices(env, signal) {
  const cached = voiceCache.get(env);
  if (cached && cached.until > Date.now()) return cached.list;
  const raw = await upstream(env, "/cognitiveservices/voices/list", { method: "GET" }, signal, async response => {
    try { return await response.json(); } catch (e) {
      if (e.name === "AbortError" || e.name === "TimeoutError") throw e;
      throw new ApiError(502, "INVALID_VOICE_RESPONSE");
    }
  });
  if (!Array.isArray(raw)) throw new ApiError(502, "INVALID_VOICE_RESPONSE");
  const list = raw.filter(v => LANGUAGES.includes(v.Locale) && v.VoiceType === "Neural" &&
    typeof v.ShortName === "string" && v.ShortName.startsWith(v.Locale + "-") &&
    !/HD|Dragon|Turbo|Multilingual|:/.test(v.ShortName)).map(v => ({
    engine: "azure", id: v.ShortName, name: v.LocalName || v.DisplayName || v.ShortName,
    lang: v.Locale, gender: ["Male", "Female"].includes(v.Gender) ? v.Gender : ""
  }));
  voiceCache.set(env, { list, until: Date.now() + 15 * 60 * 1000 });
  return list;
}

async function reserve(env, ip, count, requests) {
  // Await KV writes before calling Azure. Isolate-local queues/high-water marks prevent
  // lost updates here. KV remains eventually consistent across Cloudflare locations.
  const previous = queues.get(env.LIMITS) || Promise.resolve();
  const operation = previous.catch(() => {}).then(async () => {
    let counts = localCounts.get(env.LIMITS);
    if (!counts) { counts = new Map(); localCounts.set(env.LIMITS, counts); }
    const now = Date.now(), date = new Date(now), hour = Math.floor(now / 3600000), minute = Math.floor(now / 60000);
    for (const [key, entry] of counts) if (entry.until < now) counts.delete(key);
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${hour}:${ip}`))))
      .map(n => n.toString(16).padStart(2, "0")).join("");
    const number = (v, fallback, max) => Math.min(max, Math.max(1, Math.floor(Number(v)) || fallback));
    const month = date.toISOString().slice(0, 7);
    const items = [
      [`month:${month}`, count, number(env.MONTHLY_CHAR_LIMIT, 450000, 450000), 35 * 86400, "MONTHLY_LIMIT"],
      [`ip:${hour}:${digest}`, 1, number(env.HOURLY_IP_LIMIT, 10, 10), 7200, "HOURLY_LIMIT"],
      [`minute:${minute}`, requests, number(env.MINUTE_REQUEST_LIMIT, 18, 18), 120, "MINUTE_LIMIT"]
    ];
    try {
      const values = await Promise.all(items.map(async ([key]) => {
        const raw = await env.LIMITS.get(key);
        if (raw !== null && !/^\d+$/.test(String(raw))) throw new Error("Invalid counter");
        return Math.max(Number(raw) || 0, counts.get(key)?.value || 0);
      }));
      for (let i = 0; i < items.length; i++) {
        if (values[i] + items[i][1] > items[i][2]) throw new ApiError(429, items[i][4], i === 2 ? 60 : i === 1 ? 3600 : 86400);
      }
      // KV permits one write per second per key. Back off rather than dropping a write.
      if (items.some(([key]) => now - (counts.get(key)?.written || 0) < 1100)) throw new ApiError(429, "MINUTE_LIMIT", 2);
      for (let i = 0; i < items.length; i++) {
        const [key, increment, , ttl] = items[i];
        const value = values[i] + increment;
        counts.set(key, { value, written: now, until: now + ttl * 1000 });
        await env.LIMITS.put(key, String(value), { expirationTtl: ttl });
      }
    } catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(503, "LIMITS_UNAVAILABLE"); }
  });
  queues.set(env.LIMITS, operation);
  return operation;
}

async function synthesize(request, env) {
  configuration(env);
  const options = validate(await readJson(request));
  const list = await voices(env, request.signal);
  if (!list.some(v => v.id === options.voice && v.lang === options.lang)) throw new ApiError(400, "INVALID_VOICE");
  await reserve(env, request.headers.get("CF-Connecting-IP") || "unknown", options.text.length, options.chunks.length);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(150000)]);
  const buffers = []; let size = 0;
  for (const chunk of options.chunks) {
    if (signal.aborted) throw new ApiError(499, "CANCELLED");
    const bytes = await upstream(env, "/cognitiveservices/v1", {
      method: "POST", headers: { "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "Soile" },
      body: makeSsml(chunk, options)
    }, signal, async response => {
      if (!/^audio\//i.test(response.headers.get("content-type") || "")) { await response.body?.cancel(); throw new ApiError(502, "INVALID_AUDIO"); }
      const reader = response.body?.getReader();
      if (!reader) throw new ApiError(502, "INVALID_AUDIO");
      const parts = []; let length = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          length += value.length;
          if (size + length > 32 * 1024 * 1024) { await reader.cancel(); throw new ApiError(502, "INVALID_AUDIO"); }
          parts.push(value);
        }
      } finally { reader.releaseLock(); }
      const result = new Uint8Array(length); let at = 0;
      for (const part of parts) { result.set(part, at); at += part.length; }
      return result;
    });
    if (!bytes.length || (size += bytes.length) > 32 * 1024 * 1024) throw new ApiError(502, "INVALID_AUDIO");
    buffers.push(bytes);
  }
  const audio = new Uint8Array(size); let offset = 0;
  for (const buffer of buffers) { audio.set(buffer, offset); offset += buffer.length; }
  return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Content-Disposition": `attachment; filename="soile-${new Date().toISOString().slice(0,10)}.mp3"` } });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const allowed = env.ALLOWED_ORIGIN === "https://rusyeat.github.io" && origin === env.ALLOWED_ORIGIN;
    const headers = new Headers({ "Vary": "Origin", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    if (allowed) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "Content-Type");
      headers.set("Access-Control-Expose-Headers", "Retry-After, Content-Disposition");
    }
    try {
      if (!allowed) throw new ApiError(403, "ORIGIN_FORBIDDEN");
      const path = new URL(request.url).pathname;
      if (!["/api/voices", "/api/tts"].includes(path)) throw new ApiError(404, "NOT_FOUND");
      const method = path === "/api/voices" ? "GET" : "POST";
      if (request.method === "OPTIONS") {
        const requested = request.headers.get("Access-Control-Request-Method");
        const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "").toLowerCase().split(",").map(h => h.trim()).filter(Boolean);
        if ((requested && requested !== method) || requestedHeaders.some(h => h !== "content-type")) throw new ApiError(403, "PREFLIGHT_FORBIDDEN");
        return new Response(null, { status: 204, headers });
      }
      if (request.method !== method) throw new ApiError(405, "METHOD_NOT_ALLOWED");
      const response = method === "GET" ? Response.json({ voices: await voices(env, request.signal) }) : await synthesize(request, env);
      for (const [key, value] of headers) response.headers.set(key, value);
      return response;
    } catch (e) {
      const safe = e instanceof ApiError ? e : new ApiError(500, "INTERNAL_ERROR");
      if (safe.retryAfter) headers.set("Retry-After", String(safe.retryAfter));
      return Response.json({ error: safe.code }, { status: safe.status, headers });
    }
  }
};
