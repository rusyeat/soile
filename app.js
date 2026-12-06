import { T, SAMPLE } from "./translations.js";
import { chunkText, TEXT_LIMIT, LANGUAGES } from "./shared.js";

Object.assign(T.kk, { text:"Мәтін", privacy:"Мәтін құрылғыда сақталмайды. MP3 жасау кезінде ғана Azure қызметіне жіберіледі.", retry:"Дауыстарды қайта жүктеу", wordLong:"Бір сөз 2 000 таңбадан ұзын. Сөздер бөлінбеуі үшін оны қысқартыңыз.", invalidFile:"UTF-8 кодтауындағы .txt файлын таңдаңыз.", fileError:"Файл оқылмады.", timeout:"Күту уақыты аяқталды. Қайта көріңіз.", invalidText:"Мәтінде дыбыстауға жарамсыз таңбалар бар.", aNote:"Azure F0: жылдамдық 0,5–2×, биіктік 0,5–1,5× және дыбыс деңгейі MP3-ке енгізіледі. Жаңа баптаулар келесі тыңдау не генерация кезінде қолданылады." });
Object.assign(T.ru, { text:"Текст", privacy:"Текст не сохраняется на устройстве. Отправляется в Azure только при создании MP3.", retry:"Загрузить голоса снова", wordLong:"Одно слово длиннее 2 000 символов. Сократите его, чтобы не разрывать слова.", invalidFile:"Выберите .txt файл в кодировке UTF-8.", fileError:"Не удалось прочитать файл.", timeout:"Время ожидания истекло. Попробуйте снова.", invalidText:"В тексте есть недопустимые для озвучивания символы.", aNote:"Azure F0: скорость 0,5–2×, высота 0,5–1,5× и громкость записываются в MP3. Новые настройки применяются при следующем прослушивании или генерации." });
Object.assign(T.en, { text:"Text", privacy:"Your text is not saved on this device. It is sent to Azure only when you create an MP3.", retry:"Reload voices", wordLong:"One word exceeds 2,000 characters. Shorten it so words can stay intact.", invalidFile:"Choose a UTF-8 .txt file.", fileError:"Could not read the file.", timeout:"The request timed out. Please try again.", invalidText:"The text contains characters that cannot be synthesized.", aNote:"Azure F0: speed 0.5–2×, pitch 0.5–1.5× and volume are baked into the MP3. New settings apply to the next listen or generation." });
T.kk.decodeMissing = "Бұл браузерде MP3 дұрыстығын тексеру қолжетімсіз. Аудиофайл жасау өшірілді.";
T.ru.decodeMissing = "Этот браузер не поддерживает проверку MP3. Создание аудиофайла отключено.";
T.en.decodeMissing = "This browser cannot validate MP3 audio. Audio file generation is disabled.";

const $ = id => document.getElementById(id);
const ENGINE = window.SOILE_ENGINE === "elevenlabs" ? "elevenlabs" : "azure";
const personal = ENGINE === "elevenlabs";
if (personal) {
  Object.assign(T.kk, {aNote:"Eleven v3: жылдамдық пен биіктік қолданылмайды. Дыбыс деңгейі тек ойнатуға әсер етеді. Мәтін генерация батырмасын басқанда ElevenLabs-ке жіберіледі.",privacy:"Мәтін бұл құрылғыда сақталмайды. MP3 жасағанда ғана ElevenLabs-ке жіберіледі.",personal:"Тек өзіңізге арналған жабық нұсқа · Коммерциялық емес қолдану · Ең көбі 10 000 кредит.",credits:"Қалған кредит: ",creditLimit:"Қалған кредит мәтінге жетпейді. Мәтінді қысқартыңыз.",freeRequired:"ElevenLabs Free тарифі және қосымша төлемнің өшірілуі қажет."});
  Object.assign(T.ru, {aNote:"Eleven v3: скорость и высота не применяются. Громкость влияет только на воспроизведение. Текст отправляется в ElevenLabs после нажатия генерации.",privacy:"Текст не сохраняется на устройстве. Отправляется в ElevenLabs только при создании MP3.",personal:"Личная закрытая версия · Некоммерческое использование · Не более 10 000 кредитов.",credits:"Осталось кредитов: ",creditLimit:"На этот текст не хватает кредитов. Сократите его.",freeRequired:"Нужен тариф ElevenLabs Free с отключёнными дополнительными списаниями."});
  Object.assign(T.en, {aNote:"Eleven v3: speed and pitch are not applied. Volume affects playback only. Text is sent to ElevenLabs when you click generate.",privacy:"Your text is not saved on this device. Sent to ElevenLabs only when you create an MP3.",personal:"Personal private version · Non-commercial use · Maximum 10,000 credits.",credits:"Remaining credits: ",creditLimit:"Not enough credits for this text. Shorten it.",freeRequired:"ElevenLabs Free with overage billing disabled is required."});
}
const S = { ui: T[(navigator.language || "").slice(0, 2)] ? navigator.language.slice(0, 2) : "kk", tl:"kk-KZ", rate:1, pitch:1, vol:100, voice:{}, serverVoice:{} };
const clamp = (value, min, max, fallback) => typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
try {
  const saved = JSON.parse(localStorage.getItem("soile") || "{}");
  if (saved && typeof saved === "object") {
    if (LANGUAGES.includes(saved.tl)) S.tl = saved.tl;
    S.rate = clamp(saved.rate, .5, 2, 1); S.pitch = clamp(saved.pitch, .5, 1.5, 1); S.vol = clamp(saved.vol, 0, 100, 100);
    for (const key of ["voice", "serverVoice"]) for (const lang of LANGUAGES) {
      if (typeof saved[key]?.[lang] === "string") S[key][lang] = saved[key][lang];
    }
  }
} catch { /* Storage can be disabled. The app still works. */ }
function save() {
  try { const { ui, ...settings } = S; localStorage.setItem("soile", JSON.stringify(settings)); } catch { /* optional */ }
}
const t = key => T[S.ui][key] || key;
const supported = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const canDecode = !!(window.AudioContext || window.webkitAudioContext);
let browserVoices = [], voicesLoaded = false, voicePolls = 0;
let state = "idle", run = 0, speech = null, currentUtterance = null, status = ["idle", ""], undo = "", fileRun = 0;
let serverVoices = [], voiceState = "loading", voiceRequest = 0, voiceController = null;
let generation = null, generationId = 0, audioUrl = "", serverStatus = ["", ""];
let remaining = null;
const API = (() => {
  try {
    if (!window.SOILE_API) return "";
    const url = new URL(window.SOILE_API);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) return "";
    return url.origin;
  } catch { return ""; }
})();

function setStatus(key, extra = "") { status = [key, extra]; $("st").textContent = t(key) + extra; }
function setServerStatus(key = "", extra = "") { serverStatus = [key, extra]; $("mm").textContent = key ? t(key) + extra : ""; }
function progress(fraction) {
  const percent = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
  $("pgi").style.width = `${percent}%`; $("pg").setAttribute("aria-valuenow", percent);
}
function count() {
  const size = Array.from($("txt").value).length;
  $("cnt").textContent = `${size.toLocaleString("en-US").replaceAll(",", " ")} / 12 000`;
  $("cnt").className = `cnt${size >= TEXT_LIMIT ? " max" : ""}`;
}
function matchingVoices() {
  return browserVoices.filter(v => v.lang.replaceAll("_", "-").toLowerCase() === S.tl.toLowerCase());
}
function currentVoice() { return matchingVoices().find(v => v.voiceURI === $("voice").value); }
function controls() {
  const active = state === "speaking" || state === "paused";
  $("bl").disabled = active || !supported;
  $("bp").disabled = state !== "speaking"; $("br").disabled = state !== "paused"; $("bs").disabled = !active;
  $("bx").disabled = !$("txt").value.trim() || !supported;
  $("mk").disabled = !!generation || !canDecode || !API || voiceState !== "ready" || !serverVoices.some(v => v.lang === S.tl);
  $("mc").hidden = !generation;
}
function renderBrowserVoices() {
  const select = $("voice"), message = $("vmsg"); select.replaceChildren();
  const list = matchingVoices();
  if (!supported || !list.length) {
    select.add(new Option(t(!supported ? "unsup" : voicesLoaded ? "noVoice" : "loadV"), "")); select.disabled = true;
    message.hidden = supported && !voicesLoaded;
    message.textContent = t(supported ? "noVoiceMsg" : "unsup");
  } else {
    for (const v of list) select.add(new Option(`${v.name} (${v.lang})`, v.voiceURI));
    select.value = list.some(v => v.voiceURI === S.voice[S.tl]) ? S.voice[S.tl] : (list.find(v => v.default) || list[0]).voiceURI;
    select.disabled = false; message.hidden = true;
  }
}
function renderServerVoices() {
  const select = $("sv"), list = serverVoices.filter(v => v.lang === S.tl); select.replaceChildren();
  $("en").textContent = t("aNote") + (personal && remaining !== null ? " " + t("credits") + remaining.toLocaleString("en-US") : "");
  $("retry").hidden = !API || !["error", "ready"].includes(voiceState);
  if (!API || voiceState !== "ready" || !list.length) {
    const key = !API ? "mp3off" : voiceState === "loading" ? "loadV" : voiceState === "error" ? "srvDown" : "noSrvVoice";
    select.add(new Option(t(key), "")); select.disabled = true;
    if (!generation) $("mm").textContent = t(key);
  } else {
    for (const v of list) select.add(new Option(v.name + (v.gender ? ` · ${v.gender}` : ""), v.id));
    if (list.some(v => v.id === S.serverVoice[S.tl])) select.value = S.serverVoice[S.tl];
    select.disabled = false;
    if (!generation) canDecode ? setServerStatus(...serverStatus) : setServerStatus("decodeMissing");
  }
  controls();
}
function localize() {
  document.documentElement.lang = S.ui; $("ui").value = S.ui; $("tl").value = S.tl;
  document.querySelectorAll("[data-i]").forEach(e => e.textContent = t(e.dataset.i));
  $("engineName").textContent = personal ? "Eleven v3" : "Azure F0";
  $("personalNote").hidden = !personal; $("personalNote").textContent = personal ? t("personal") : "";
  $("logoutForm").hidden = !personal;
  if (personal) { $("rate").disabled = true; $("pitch").disabled = true; $("personalNote").style.marginBottom = "14px"; }
  $("txt").placeholder = t("ph"); $("txt").lang = S.tl;
  $("pg").setAttribute("aria-label", t("listen")); document.title = "Söile · Мәтінге дауыс беріңіз";
  renderBrowserVoices(); setServerStatus(...serverStatus); renderServerVoices(); setStatus(...status); count();
}
function sliders() {
  for (const k of ["rate", "pitch", "vol"]) $(k).value = S[k];
  $("rv").textContent = `${S.rate.toFixed(1)}×`; $("pv").textContent = `${S.pitch.toFixed(1)}×`; $("vv").textContent = `${S.vol}%`;
}
function loadBrowserVoices() {
  if (!supported) return;
  try { browserVoices = window.speechSynthesis.getVoices(); } catch { browserVoices = []; }
  if (browserVoices.length || voicePolls >= 20) voicesLoaded = true;
  renderBrowserVoices(); controls();
}
async function loadServerVoices() {
  if (!API) { voiceState = "off"; renderServerVoices(); return; }
  voiceController?.abort(); const controller = new AbortController(); voiceController = controller;
  const id = ++voiceRequest; voiceState = "loading"; renderServerVoices();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(API + "/api/voices", { signal: controller.signal, cache:"no-store" });
    if (!response.ok) throw new Error("VOICES_UNAVAILABLE");
    const data = await response.json();
    if (!Array.isArray(data.voices)) throw new Error("INVALID_VOICES");
    if (id !== voiceRequest) return;
    serverVoices = data.voices.filter(v => v.engine === ENGINE && LANGUAGES.includes(v.lang) && typeof v.id === "string" && typeof v.name === "string");
    remaining = Number.isFinite(data.remaining) ? data.remaining : null;
    voiceState = "ready";
  } catch { if (id !== voiceRequest) return; serverVoices = []; voiceState = "error"; }
  finally { clearTimeout(timer); if (id === voiceRequest) { voiceController = null; renderServerVoices(); } }
}

function speakNext(id) {
  if (id !== run || !speech || state !== "speaking" || currentUtterance) return;
  if (speech.index >= speech.chunks.length) { currentUtterance = null; state = "done"; progress(1); setStatus("done"); controls(); return; }
  const text = speech.chunks[speech.index];
  if (!text.trim()) { speech.done += Array.from(text).length; speech.index++; speakNext(id); return; }
  const utterance = new SpeechSynthesisUtterance(text); currentUtterance = utterance;
  Object.assign(utterance, speech.settings);
  utterance.onboundary = event => {
    if (id === run && speech) progress((speech.done + Array.from(text.slice(0, event.charIndex)).length) / speech.total);
  };
  utterance.onend = () => {
    if (id !== run || !speech) return;
    currentUtterance = null; speech.done += Array.from(text).length; speech.index++; progress(speech.done / speech.total); speakNext(id);
  };
  utterance.onerror = event => {
    if (id !== run) return;
    stop(); setStatus("error", event.error || "speech");
  };
  window.speechSynthesis.speak(utterance);
}
function start() {
  if (!supported) { setStatus("unsup"); return; }
  const text = $("txt").value;
  if (!text.trim()) { setStatus("empty"); return; }
  loadBrowserVoices(); const voice = currentVoice();
  if (!voice) { $("vmsg").hidden = false; setStatus("noVoice"); return; }
  let chunks;
  try {
    try { chunks = chunkText(text, 200); } catch { chunks = chunkText(text, 2000); }
  } catch { setStatus("wordLong"); return; }
  stop(); $("au").pause(); window.speechSynthesis.resume();
  const id = ++run;
  speech = { chunks, index:0, done:0, total:Array.from(text).length, settings:{ voice, lang:S.tl, rate:S.rate, pitch:S.pitch, volume:S.vol / 100 } };
  state = "speaking"; progress(0); setStatus("speaking"); controls();
  // Chrome needs a task boundary between cancel and speak. Guard against old timers.
  setTimeout(() => speakNext(id), 60);
}
function stop() {
  run++; currentUtterance = null; speech = null;
  if (supported) { window.speechSynthesis.cancel(); window.speechSynthesis.resume(); }
  state = "idle"; progress(0); setStatus("idle"); controls();
}
$("bl").onclick = start; $("bx").onclick = start; $("bs").onclick = stop;
$("bp").onclick = () => { if (state !== "speaking") return; state = "paused"; window.speechSynthesis.pause(); setStatus("paused"); controls(); };
$("br").onclick = () => {
  if (state !== "paused") return;
  state = "speaking"; window.speechSynthesis.resume(); if (!currentUtterance) speakNext(run); setStatus("speaking"); controls();
};

function resetAudio() {
  const audio = $("au"); audio.pause(); audio.hidden = true; audio.removeAttribute("src"); audio.load();
  $("dl").hidden = true; $("dl").removeAttribute("href");
  $("attribution").hidden = true;
  if (audioUrl) URL.revokeObjectURL(audioUrl); audioUrl = "";
}
function cancelGeneration(show = true) {
  generationId++;
  if (generation) {
    generation.controller.abort(); generation.context?.close().catch(() => {});
    clearTimeout(generation.timer); generation = null;
  }
  resetAudio(); if (show) setServerStatus("cancelled"); controls();
}
function serverError(code) {
  if (code === "CREDIT_LIMIT") return t("creditLimit");
  if (code === "FREE_PLAN_REQUIRED") return t("freeRequired");
  if (/LIMIT/.test(code)) return t("limitErr");
  if (/TIMEOUT/.test(code)) return t("timeout");
  if (code === "WORD_TOO_LONG") return t("wordLong");
  if (code === "INVALID_VOICE") return t("noSrvVoice");
  if (code === "INVALID_TEXT") return t("invalidText");
  if (/AUDIO/.test(code)) return t("badAudio");
  return t("srvDown");
}
function waitForAudio(audio, signal) {
  return new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timer); audio.removeEventListener("canplay", ready); audio.removeEventListener("error", failed); signal.removeEventListener("abort", aborted);
      error ? reject(error) : resolve();
    };
    const ready = () => finish(Number.isFinite(audio.duration) && audio.duration > 0 ? null : new Error("INVALID_AUDIO"));
    const failed = () => finish(new Error("INVALID_AUDIO"));
    const aborted = () => finish(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(() => finish(new Error("INVALID_AUDIO")), 15000);
    audio.addEventListener("canplay", ready); audio.addEventListener("error", failed); signal.addEventListener("abort", aborted, { once:true });
    if (signal.aborted) aborted(); else if (audio.readyState >= 3) ready();
  });
}
async function makeAudio() {
  if (generation) return;
  if (!canDecode) { setServerStatus("decodeMissing"); return; }
  const text = $("txt").value, voice = $("sv").value;
  if (!text.trim()) { setServerStatus("empty"); return; }
  if (Array.from(text).length > TEXT_LIMIT) { setServerStatus("tooLong"); return; }
  try { chunkText(text, 2000); } catch { setServerStatus("wordLong"); return; }
  if (!API || !serverVoices.some(v => v.id === voice && v.lang === S.tl)) { setServerStatus(API ? "noSrvVoice" : "mp3off"); return; }
  stop(); resetAudio(); const id = ++generationId;
  const op = { controller:new AbortController(), context:null, timer:null, url:"" }; generation = op;
    op.timer = setTimeout(() => op.controller.abort(), personal ? 270000 : 180000); setServerStatus("busy"); controls();
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("INVALID_AUDIO");
    op.context = new AudioContextClass();
    const response = await fetch(API + "/api/tts", {
      method:"POST", headers:{ "Content-Type":"application/json" }, signal:op.controller.signal,
      body:JSON.stringify({ text, lang:S.tl, engine:ENGINE, voice, rate:personal ? 1 : S.rate, pitch:personal ? 1 : S.pitch, volume:S.vol })
    });
    if (id !== generationId) return;
    if (!response.ok) { let code = "AZURE_UNAVAILABLE"; try { code = (await response.json()).error || code; } catch { /* generic */ } throw new Error(response.status === 429 && code !== "CREDIT_LIMIT" ? "RATE_LIMIT" : code); }
    if (!/^audio\/mpeg(?:;|$)/i.test(response.headers.get("content-type") || "")) throw new Error("INVALID_AUDIO");
    const bytes = await response.arrayBuffer();
    if (id !== generationId) return;
    if (!bytes.byteLength || bytes.byteLength > 32 * 1024 * 1024) throw new Error("INVALID_AUDIO");
    let decoded;
    try { decoded = await op.context.decodeAudioData(bytes.slice(0)); }
    catch { throw new Error("INVALID_AUDIO"); }
    if (id !== generationId) return;
    if (!decoded.length || !Number.isFinite(decoded.duration) || decoded.duration <= 0) throw new Error("INVALID_AUDIO");
    op.url = URL.createObjectURL(new Blob([bytes], { type:"audio/mpeg" }));
    const audio = $("au"); audio.src = op.url; audio.load();
    await waitForAudio(audio, op.controller.signal);
    if (id !== generationId) return;
    audioUrl = op.url; op.url = ""; audio.hidden = false; audio.volume = personal ? S.vol/100 : 1;
    $("dl").href = audioUrl; $("dl").download = `soile-${personal ? "elevenlabs.io-" : ""}${new Date().toISOString().slice(0,10)}.mp3`; $("dl").hidden = false;
    $("attribution").hidden = !personal;
    setServerStatus("okAudio");
  } catch (error) {
    if (id !== generationId) return;
    resetAudio(); setServerStatus("srvErr", error.name === "AbortError" ? t("timeout") : serverError(error.message));
  } finally {
    clearTimeout(op.timer); if (op.url) URL.revokeObjectURL(op.url);
    op.context?.close().catch(() => {});
    if (id === generationId) { generation = null; controls(); if (personal) loadServerVoices(); }
  }
}
$("mk").onclick = makeAudio; $("mc").onclick = () => cancelGeneration(); $("retry").onclick = loadServerVoices;
$("au").addEventListener("play", () => { if (state === "speaking" || state === "paused") stop(); });
$("au").addEventListener("error", () => { if (!generation && audioUrl) { resetAudio(); setServerStatus("badAudio"); } });

$("ui").onchange = event => { S.ui = event.target.value; localize(); };
$("tl").onchange = event => { S.tl = event.target.value; stop(); cancelGeneration(false); setServerStatus(); save(); localize(); };
$("voice").onchange = event => { S.voice[S.tl] = event.target.value; save(); };
$("sv").onchange = event => { S.serverVoice[S.tl] = event.target.value; save(); };
for (const key of ["rate", "pitch", "vol"]) $(key).oninput = event => { S[key] = Number(event.target.value); if (personal && key === "vol") $("au").volume = S.vol/100; save(); sliders(); };
$("reset").onclick = () => {
  S.rate = 1; S.pitch = 1; S.vol = 100; S.voice = {}; S.serverVoice = {};
  save(); sliders(); renderBrowserVoices(); renderServerVoices();
};
function textChanged() {
  fileRun++; stop(); if (generation) cancelGeneration(false);
  const points = Array.from($("txt").value);
  if (points.length > TEXT_LIMIT) { $("txt").value = points.slice(0, TEXT_LIMIT).join(""); setStatus("tooLong"); }
  count(); controls();
}
$("txt").oninput = event => { if (!event.isComposing) textChanged(); };
$("txt").addEventListener("compositionend", textChanged);
$("sample").onclick = () => { $("txt").value = SAMPLE[S.tl]; textChanged(); };
$("clear").onclick = () => {
  if (!$("txt").value) return; undo = $("txt").value; $("txt").value = "";
  $("restore").hidden = false; textChanged(); resetAudio(); setStatus("cleared");
};
$("restore").onclick = () => { $("txt").value = undo; undo = ""; $("restore").hidden = true; textChanged(); };
$("file").onchange = async event => {
  const file = event.target.files[0]; event.target.value = ""; if (!file) return;
  if (!/\.txt$/i.test(file.name)) { setStatus("invalidFile"); return; }
  if (file.size > 200000) { setStatus("bigFile"); return; }
  const id = ++fileRun;
  try {
    const bytes = await file.arrayBuffer();
    let text;
    try { text = new TextDecoder("utf-8", { fatal:true }).decode(bytes); } catch { if (id === fileRun) setStatus("invalidFile"); return; }
    if (id !== fileRun) return;
    $("txt").value = text; textChanged();
  } catch { if (id === fileRun) setStatus("fileError"); }
};

if (personal) { S.rate = 1; S.pitch = 1; }
save(); sliders(); localize(); controls(); setStatus("idle"); loadServerVoices();
if (supported) {
  loadBrowserVoices(); window.speechSynthesis.addEventListener("voiceschanged", loadBrowserVoices);
  const poll = setInterval(() => { voicePolls++; loadBrowserVoices(); if (voicePolls >= 20) clearInterval(poll); }, 250);
  window.addEventListener("focus", loadBrowserVoices);
}
window.addEventListener("pagehide", () => { stop(); cancelGeneration(false); voiceController?.abort(); });
