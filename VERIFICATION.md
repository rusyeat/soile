# Söile verification — 2026-12-06

## Later change: personal ElevenLabs instance

The user explicitly requested ElevenLabs again and confirmed that only they will use it.
`personal/` is a separate password-protected Worker, not an open shared-key service.
Worker: https://soile-personal.soile.workers.dev. Secrets are still pending, so actual ElevenLabs
voices and speech have not been tested. A deployed shell is not a verified speech service.

`npm test`: **26 passed** (15 Azure/shared tests, 11 personal authentication/credit/engine tests).
The existing browser suite passed 29 tests with 3 Windows WebKit audio skips after the shared UI changes.
The personal flow additionally passed desktop Chromium, mobile Chromium and Firefox (3 tests).
Its Windows WebKit case is skipped because there is no Web Audio API on that platform.
All personal provider responses and key values in tests are mocks; playback uses the MP3 test tone.

Verified personal behavior: secure signed owner sessions, same-origin POSTs, login rate limiting,
hourly generation limit, free-plan/overage checks, maximum 10,000 credits, premade voices only,
explicit v3/kk language request, protected assets, attribution filename and label, playback-only volume,
and logout. Actual provider quotas are still the hard spending boundary; KV reservations are approximate
across locations. No paid plan or payment method was added.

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

- Cloudflare: Wrangler authentication is confirmed. The private Worker and its KV namespace were deployed.
- Azure: no real key/region is configured; resource tier F0 has not been checked in the account.
- Consequently, actual Azure voices/list, Kazakh synthesis, concatenated Azure MP3 quality,
  live Worker deployment and live GitHub Pages end-to-end playback have **not** passed yet.
- Public Azure `config.js` remains empty, and its KV namespace/region placeholders deliberately block deployment.
- The personal ElevenLabs integration was added only after the user's later private-use request.

Before final publication, authenticate Cloudflare, verify/create the Azure **F0** resource, install its
key through Wrangler's hidden secret prompt or Cloudflare's secret field, create the KV namespace,
deploy, set config.js, and run real Kazakh/Russian/English synthesis and downloaded-file playback.
