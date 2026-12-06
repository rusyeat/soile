import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const voiceData = [
  { engine:"azure", id:"kk-KZ-AigulNeural", name:"Айгүл", lang:"kk-KZ", gender:"Female" },
  { engine:"azure", id:"kk-KZ-DauletNeural", name:"Дәулет", lang:"kk-KZ", gender:"Male" },
  { engine:"azure", id:"ru-RU-SvetlanaNeural", name:"Светлана", lang:"ru-RU", gender:"Female" },
  { engine:"azure", id:"en-US-JennyNeural", name:"Jenny", lang:"en-US", gender:"Female" }
];
const cors = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"content-type", "Access-Control-Allow-Methods":"POST,GET,OPTIONS" };
const kazakh = "Ә Ғ Қ Ң Ө Ұ Ү Һ І — ә ғ қ ң ө ұ ү һ і.\n\nҚазақстан, 2026 жыл: +5°C! 😀";

async function setup(page, { voices = true, delayVoices = false, saved = null } = {}) {
  const errors = [], consoleErrors = [], posts = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") consoleErrors.push(m.text()); });
  await page.addInitScript(({ voices, delayVoices, saved }) => {
    if (saved) localStorage.setItem("soile", JSON.stringify(saved));
    const createUrl = URL.createObjectURL.bind(URL), revokeUrl = URL.revokeObjectURL.bind(URL);
    window.__urls = { created:[], revoked:[] };
    URL.createObjectURL = blob => { const url = createUrl(blob); window.__urls.created.push(url); return url; };
    URL.revokeObjectURL = url => { window.__urls.revoked.push(url); revokeUrl(url); };
    const state = { utterances:[], events:{}, paused:false, cancelCount:0, resumeCount:0, available:voices && !delayVoices };
    const voiceList = [
      { voiceURI:"kk-1", name:"Қазақша", lang:"kk-KZ", default:true },
      { voiceURI:"ru-1", name:"Русский", lang:"ru-RU" },
      { voiceURI:"en-1", name:"English", lang:"en-US" }
    ];
    window.__speechMock = state;
    window.__loadVoices = () => { state.available = voices; for (const listener of state.events.voiceschanged || []) listener(); };
    Object.defineProperty(window, "speechSynthesis", { value:{
      getVoices:() => state.available ? voiceList : [],
      addEventListener:(name, callback) => { (state.events[name] ||= []).push(callback); },
      speak:utterance => state.utterances.push(utterance),
      cancel:() => state.cancelCount++, pause:() => { state.paused = true; }, resume:() => { state.paused = false; state.resumeCount++; }
    }, configurable:true });
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  }, { voices, delayVoices, saved });
  await page.route("**/config.js", route => route.fulfill({ contentType:"text/javascript", body:'window.SOILE_API="https://azure.test";' }));
  await page.route("https://azure.test/api/**", async route => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status:204, headers:cors });
    if (request.url().endsWith("/voices")) return route.fulfill({ json:{ voices:voiceData }, headers:cors });
    posts.push(request.postDataJSON());
    await route.fulfill({ body:await readFile(new URL("../fixtures/tone.mp3", import.meta.url)), contentType:"audio/mpeg", headers:cors });
  });
  await page.goto("/"); await page.waitForLoadState("networkidle");
  await expect(page.locator("#sv")).toBeEnabled();
  return { errors, consoleErrors, posts };
}

test("layout, exact headings, separate languages, text privacy and no pre-click text requests", async ({ page }) => {
  const { posts, errors, consoleErrors } = await setup(page);
  await expect(page.locator("h1")).toHaveText("Мәтінге дауыс беріңіз");
  await page.locator("#txt").fill(kazakh);
  for (const ui of ["en", "ru", "kk"]) {
    await page.locator("#ui").selectOption(ui);
    await expect(page.locator("#txt")).toHaveValue(kazakh);
    await expect(page.locator("h1")).toHaveText("Мәтінге дауыс беріңіз");
    await expect(page.locator("#tl")).toHaveValue("kk-KZ");
  }
  for (const lang of ["ru-RU", "en-US", "kk-KZ"]) {
    await page.locator("#tl").selectOption(lang);
    await expect(page.locator("#txt")).toHaveValue(kazakh);
    const choices = await page.locator("#sv option").evaluateAll(nodes => nodes.map(n => n.value));
    expect(choices.every(v => v.startsWith(lang))).toBeTruthy();
  }
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("soile")));
  expect(saved).not.toHaveProperty("text"); expect(saved).not.toHaveProperty("ui");
  expect(JSON.stringify(saved)).not.toContain(kazakh);
  expect(posts).toHaveLength(0); expect(errors).toEqual([]); expect(consoleErrors).toEqual([]);
  if (!await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext))) {
    await expect(page.locator("#mk")).toBeDisabled(); await expect(page.locator("#mm")).toContainText("MP3");
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test("12,000 characters include full Unicode and clear/restore and UTF-8 uploads work", async ({ page }) => {
  test.setTimeout(60000); // Native insertion of 3,000 emoji/paragraph lines is slow in Chromium.
  const { errors } = await setup(page);
  const long = "Ә 😀\n".repeat(3000); // 12,000 code points, 15,000 UTF-16 code units.
  await page.locator("#txt").fill(long);
  await expect(page.locator("#cnt")).toHaveText("12 000 / 12 000");
  await expect(page.locator("#txt")).toHaveValue(long);
  await page.locator("#clear").click(); await expect(page.locator("#txt")).toHaveValue("");
  await page.locator("#restore").click(); await expect(page.locator("#txt")).toHaveValue(long);
  await page.locator("#txt").fill(long + "extra"); await expect(page.locator("#txt")).toHaveValue(long);
  await page.locator("#file").setInputFiles({ name:"қазақша.txt", mimeType:"text/plain", buffer:Buffer.from(kazakh) });
  await expect(page.locator("#txt")).toHaveValue(kazakh);
  await page.locator("#file").setInputFiles({ name:"broken.txt", mimeType:"text/plain", buffer:Buffer.from([0xff,0xfe,0x61]) });
  await expect(page.locator("#txt")).toHaveValue(kazakh);
  await page.reload(); await expect(page.locator("#txt")).toHaveValue(""); expect(errors).toEqual([]);
});

test("all settings apply to speech, pause at a boundary resumes, stop/restart ignores stale events", async ({ page }) => {
  const { errors } = await setup(page);
  await page.locator("#ui").selectOption("en");
  const text = "Қазақстан.\n".repeat(30);
  await page.locator("#txt").fill(text);
  for (const [id, value] of [["rate",2],["pitch",1.5],["vol",30]]) {
    await page.locator(`#${id}`).evaluate((element, value) => { element.value = value; element.dispatchEvent(new Event("input", { bubbles:true })); }, value);
  }
  await expect(page.locator("#rv")).toHaveText("2.0×"); await expect(page.locator("#pv")).toHaveText("1.5×"); await expect(page.locator("#vv")).toHaveText("30%");
  await page.locator("#bl").click(); await expect.poll(() => page.evaluate(() => window.__speechMock.utterances.length)).toBe(1);
  expect(await page.evaluate(() => { const u=window.__speechMock.utterances[0]; return {rate:u.rate,pitch:u.pitch,volume:u.volume,lang:u.lang,voice:u.voice.voiceURI}; })).toEqual({rate:2,pitch:1.5,volume:.3,lang:"kk-KZ",voice:"kk-1"});
  await page.locator("#bp").click(); await expect(page.locator("#st")).toHaveText("Paused");
  await page.evaluate(() => window.__speechMock.utterances[0].onend());
  expect(await page.evaluate(() => window.__speechMock.utterances.length)).toBe(1);
  await page.locator("#br").click(); await expect.poll(() => page.evaluate(() => window.__speechMock.utterances.length)).toBe(2);
  await page.locator("#bs").click(); await page.evaluate(() => window.__speechMock.utterances[1].onend());
  await expect(page.locator("#st")).toHaveText("Ready"); await expect(page.locator("#pg")).toHaveAttribute("aria-valuenow","0");
  await page.locator("#bx").click(); await expect.poll(() => page.evaluate(() => window.__speechMock.utterances.length)).toBe(3);
  await page.locator("#bs").click(); await page.locator("#reset").click();
  await expect(page.locator("#rv")).toHaveText("1.0×"); await expect(page.locator("#pv")).toHaveText("1.0×"); await expect(page.locator("#vv")).toHaveText("100%");
  expect(errors).toEqual([]);
});

test("async browser voice loading and missing Kazakh voice never choose Russian", async ({ page }) => {
  const { errors } = await setup(page, { delayVoices:true });
  await expect(page.locator("#voice")).toBeDisabled();
  await page.evaluate(() => window.__loadVoices()); await expect(page.locator("#voice")).toBeEnabled();
  await page.evaluate(() => { window.speechSynthesis.getVoices = () => [{voiceURI:"ru",name:"Russian",lang:"ru-RU"}]; window.dispatchEvent(new Event("focus")); });
  await page.locator("#txt").fill(kazakh); await page.locator("#bl").click();
  await expect(page.locator("#vmsg")).toBeVisible();
  expect(await page.evaluate(() => window.__speechMock.utterances.length)).toBe(0); expect(errors).toEqual([]);
});

test("empty text sends nothing, then real MP3 fixture decodes, downloads and plays", async ({ page }, testInfo) => {
  const { posts, errors, consoleErrors } = await setup(page);
  test.skip(!await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext)), "This platform's WebKit has no Web Audio API; real Safari audio still requires macOS/iOS verification.");
  await page.locator("#ui").selectOption("en");
  await page.locator("#bl").click(); await expect(page.locator("#st")).toHaveText("Enter some text first.");
  await page.locator("#mk").click(); expect(posts).toHaveLength(0); await expect(page.locator("#dl")).toBeHidden();
  await page.locator("#txt").fill(kazakh); await page.locator("#mk").click();
  await expect(page.locator("#dl")).toBeVisible(); await expect(page.locator("#au")).toBeVisible();
  expect(posts).toHaveLength(1); expect(posts[0].text).toBe(kazakh); expect(posts[0].engine).toBe("azure");
  const downloadPromise = page.waitForEvent("download"); await page.locator("#dl").click(); const download = await downloadPromise;
  const path = testInfo.outputPath("download.mp3"); await download.saveAs(path);
  const probe = JSON.parse(execFileSync("ffprobe", ["-v","error","-show_streams","-show_format","-of","json",path], {encoding:"utf8"}));
  expect(probe.streams[0].codec_name).toBe("mp3"); expect(probe.streams[0].sample_rate).toBe("24000"); expect(probe.streams[0].channels).toBe(1);
  await page.locator("#au").evaluate(async audio => { await audio.play(); });
  await expect.poll(() => page.locator("#au").evaluate(audio => audio.currentTime)).toBeGreaterThan(0);
  const audioHref = await page.locator("#dl").getAttribute("href");
  await page.locator("#clear").click(); await expect(page.locator("#dl")).toBeHidden();
  expect(await page.evaluate(url => window.__urls.revoked.includes(url), audioHref)).toBeTruthy();
  expect(errors).toEqual([]); expect(consoleErrors).toEqual([]);
});

test("generation failures and invalid audio never expose a download", async ({ page }) => {
  const { errors } = await setup(page); await page.locator("#ui").selectOption("en"); await page.locator("#txt").fill(kazakh);
  test.skip(!await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext)), "No Web Audio API in this platform's WebKit.");
  for (const kind of ["rate","unavailable","invalid"]) {
    await page.route("https://azure.test/api/tts", route => kind === "invalid"
      ? route.fulfill({body:"not an mp3",contentType:"audio/mpeg",headers:cors})
      : route.fulfill({status:kind === "rate" ? 429 : 503,json:{error:kind === "rate" ? "HOURLY_LIMIT" : "NOT_CONFIGURED"},headers:cors}));
    await page.locator("#mk").click(); await expect(page.locator("#mk")).toBeEnabled();
    await expect(page.locator("#dl")).toBeHidden(); await expect(page.locator("#au")).toBeHidden();
    await expect(page.locator("#mm")).toContainText("Could not create audio");
  }
  expect(errors).toEqual([]);
});

test("cancel, restart and UI changes do not let a stale generation replace audio", async ({ page }) => {
  const { errors } = await setup(page); await page.locator("#ui").selectOption("en"); await page.locator("#txt").fill(kazakh);
  test.skip(!await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext)), "No Web Audio API in this platform's WebKit.");
  let resolveFirst;
  const firstGate = new Promise(resolve => { resolveFirst = resolve; }); let calls = 0;
  await page.route("https://azure.test/api/tts", async route => {
    calls++; if (calls === 1) await firstGate;
    await route.fulfill({body:await readFile(new URL("../fixtures/tone.mp3",import.meta.url)),contentType:"audio/mpeg",headers:cors}).catch(() => {});
  });
  await page.locator("#mk").click(); await expect.poll(() => calls).toBe(1);
  await page.locator("#mc").click(); await expect(page.locator("#mm")).toHaveText("Cancelled.");
  await page.locator("#mk").click(); await expect(page.locator("#dl")).toBeVisible();
  const href = await page.locator("#dl").getAttribute("href"); resolveFirst();
  await page.locator("#ui").selectOption("ru"); await expect(page.locator("#dl")).toHaveAttribute("href",href);
  await expect(page.locator("#txt")).toHaveValue(kazakh); expect(errors).toEqual([]);
});

test("server voice failure can be retried; malformed saved settings cannot break the editor", async ({ page }) => {
  const { errors } = await setup(page, { saved:{tl:"invalid",pitch:99,rate:"bad",vol:-5,voice:null,text:"must not load"} });
  await expect(page.locator("#txt")).toHaveValue(""); await expect(page.locator("#tl")).toHaveValue("kk-KZ");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("soile")))).not.toHaveProperty("text");
  await expect(page.locator("#pitch")).toHaveValue("1.5");
  await page.route("https://azure.test/api/voices", route => route.fulfill({ status:503,json:{error:"NOT_CONFIGURED"},headers:cors }));
  await page.locator("#retry").click(); await expect(page.locator("#sv")).toBeDisabled();
  await page.route("https://azure.test/api/voices", route => route.fulfill({ json:{voices:voiceData},headers:cors }));
  await page.locator("#retry").click(); await expect(page.locator("#sv")).toBeEnabled(); expect(errors).toEqual([]);
});
