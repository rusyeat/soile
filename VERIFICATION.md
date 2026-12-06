# Söile verification — 2026-12-06

## Later change: personal ElevenLabs instance

The user explicitly requested ElevenLabs again and confirmed that only they will use it.
`personal/` is a separate password-protected Worker, not an open shared-key service.
Worker: https://soile-personal.soile.workers.dev. Both secrets are configured. The owner's
replacement key now passes User read, Models read and Voices read checks; its value was never
retrieved from Cloudflare or included in browser code, files or test output.

`npm test`: **27 passed** (15 Azure/shared tests, 12 personal authentication/credit/diagnostic tests).
The existing browser suite passed 29 tests with 3 Windows WebKit audio skips after the shared UI changes.
The personal flow additionally passed desktop Chromium, mobile Chromium and Firefox (3 tests).
Its Windows WebKit case is skipped because there is no Web Audio API on that platform.
These automated suite provider responses and key values are mocks; their playback uses the MP3 test tone.
After the final download-spacing change, the personal browser suite again passed **3 tests, 1 skipped**.

### Actual live ElevenLabs verification

An isolated real Chromium browser opened the deployed HTTPS URL without cookies, received the
password form, submitted the owner's saved password in memory and followed a real **303** login.
No route interception, fake provider or mocked audio was used in this live test.
The API returned **21 premade voices**, and the account reported **Free**, initially 0/10,000 used.
All three language requests used the live server-side `eleven_v3` path and returned HTTP 200:

| Language | Input characters | MP3 duration | Download bytes |
| --- | ---: | ---: | ---: |
| kk-KZ | 68 | 5.44 s | 88,232 |
| ru-RU | 49 | 3.28 s | 53,541 |
| en-US | 50 | 3.20 s | 52,287 |

For each file, Chromium completed Web Audio decoding and media loading (readyState 4), actually
advanced playback time, then downloaded the file through the visible download link.
`ffprobe` confirmed MP3, **44,100 Hz, mono**, for all three downloaded files. There were no page errors
or failed API responses in these flows. Filenames contain `elevenlabs.io`, and the visible player
label reads `Generated with elevenlabs.io`.
This verifies real browser playback programmatically; **no human listening or pronunciation assessment**
was performed. Real Safari on macOS/iOS remains untested.

The three inputs reserved 167 units, so the conservative application allowance is **9,833**.
Final provider accounting reported **133 used / 10,000**, leaving 9,867 provider units.
The application's reservation is intentionally stricter than model-dependent provider billing.
Responsive layouts were inspected at 1280 and 375 CSS pixels without horizontal overflow. An 8 px gap
now separates the attribution label from the download button, which previously overlapped.

The spacing fix is deployed in version `0c76606c-19f1-480e-bd0b-e67c243f189d`.
Post-deployment checks confirmed authenticated HTML and voices HTTP 200, the new CSS in served HTML,
21 voices for each supported language, unchanged allowance, and HTTP 401 for unauthenticated config.js.

Official documentation was rechecked on 2026-12-06. The [API pricing page](https://elevenlabs.io/pricing/api)
now displays USD rates (v3: $0.08 per 1,000 characters), while this actual subscription endpoint still
reports a Free 10,000-unit allowance. No paid plan or payment method was added.
[Billing](https://elevenlabs.io/docs/overview/administration/billing) requires non-commercial use and
attribution on Free. [OEM section 2.B](https://elevenlabs.io/oem-terms) restricts providing the service
to other users on Free; the private owner-only deployment follows the user's later scope change.
[Models documentation](https://elevenlabs.io/docs/overview/models) still lists v3; v4 exists but was not
substituted for the requested, live-tested v3 integration.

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

The private ElevenLabs instance is live and verified as described above. Public Azure/GitHub Pages
publication remains separate and incomplete. It still requires the owner's Azure **F0** resource,
region and secret key, followed by actual voices/list, Worker deployment, config.js wiring and live
Kazakh/Russian/English synthesis and downloaded-file playback. No public ElevenLabs service was added.
