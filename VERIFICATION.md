# Söile verification — 2026-12-06

## Worker

`npm test`: **15 passed**. Mocked Azure fetch and KV cover Kazakh/emoji chunk order,
paragraphs and XML escaping, 12,000 code points, settings, bad voices, removed engines,
CORS/preflight, request size, monthly/hourly/minute limits, concurrent reservations,
stale KV reads, storage failures, upstream errors, timeouts and cancellation.

`npm run worker:check`: Wrangler dry-run bundles the Worker successfully. This is not a deployment.

## Browser

`npx playwright test --reporter=dot`: **29 passed, 3 skipped** across desktop Chromium
1280px, mobile Chromium 375px, Firefox and WebKit. After the final decoder-error and URL-cleanup
changes, the affected subset passed **14 tests, 2 skipped**.

Tests exercise all UI languages, independent speech languages, unchanged text, exact headings,
12,000-character Unicode input, clear/restore, valid/invalid UTF-8 files, every setting,
pause/resume at a chunk boundary, stop/restart, late voices, no Kazakh fallback,
pre-click privacy, generation errors, cancellation, stale responses, download and Blob URL cleanup.
Successful flows have no page errors or console errors. Expected failing HTTP requests are
only simulated in dedicated error tests.

API responses and speechSynthesis event timing in this suite are **mocked**. The MP3 fixture is
a generated 440 Hz tone, not Azure speech. Chromium and Firefox actually decode it with Web Audio,
load it into the native player, advance playback time, download it, and inspect it with ffprobe:
MP3, 24,000 Hz, mono. The tone is not evidence of Kazakh pronunciation or Azure integration.

Windows Playwright WebKit exposes neither AudioContext nor webkitAudioContext. Its three
audio-generation cases are skipped, and generation is visibly disabled for that capability.
WebKit UI, voice loading, text and settings checks passed. Real Safari on macOS/iOS remains untested.

Desktop/mobile screenshots were rendered and inspected. No horizontal overflow at 1280px or 375px.
The design-skill gate returned `GATE: OFF (no build active)`; no design-gate pass is claimed.
The existing application layout and brief's colors were retained, without marketing sections.

## Actual native speech playback, without mocks

Windows Chromium found only Microsoft Irina and Pavel (`ru-RU`). A Russian sample produced native
`start`, `pause`, `resume` and `end` events, with final UI status `Finished` and no page errors.
This confirms native speech execution and playback events. No human listening assessment was performed.
This machine has no native Kazakh or English voice; those missing-voice paths are verified rather
than substituting another language.

## Pending credentials and live verification

- Cloudflare: Wrangler reported that the user is not authenticated.
- Azure: no real key/region is configured; resource tier F0 has not been checked in the account.
- Consequently, actual Azure voices/list, Kazakh synthesis, concatenated Azure MP3 quality,
  live Worker deployment and live GitHub Pages end-to-end playback have **not** passed yet.
- `config.js` remains empty, and the KV namespace/region placeholders deliberately block deployment.
- No paid plan, payment method or ElevenLabs integration has been added.

Before final publication, authenticate Cloudflare, verify/create the Azure **F0** resource, install its
key through Wrangler's hidden secret prompt or Cloudflare's secret field, create the KV namespace,
deploy, set config.js, and run real Kazakh/Russian/English synthesis and downloaded-file playback.
