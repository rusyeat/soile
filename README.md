# Söile — мәтінге дауыс беріңіз

Қазақша, орысша және ағылшынша мәтінді тыңдау және MP3 жасау. Тегін, жарнамасыз, аккаунтсыз.
Бастапқы статикалық интерфейс сақталды. Framework, дерекқор және frontend build қадамы жоқ.
Жария сайт тек Azure Speech **Free F0** қызметін қолданады. Пайдаланушының кейінгі сұрауы бойынша
ElevenLabs үшін бөлек, құпиясөзбен жабылатын жеке нұсқа дайындалды: [personal/README.md](personal/README.md).

## Құрылымы

- `index.html`, `app.js`, `translations.js`: редактор, kk/ru/en интерфейсі, браузерлік тыңдау және серверлік MP3.
- `shared.js`: frontend пен Worker қолданатын Unicode және сөз шекараларын сақтайтын бөлу алгоритмі.
- `config.js`: ашық Worker URL-і ғана; құпия кілт болмайды.
- `worker/index.js`, `worker/wrangler.toml`: Azure проксиі және KV лимиттері.
- `tests/worker.test.js`: Node unit tests, Azure/KV mock-тары.
- `tests/browser/`: нақты Chromium, Firefox және WebKit-тағы Playwright сынақтары. API мен speechSynthesis оқиғалары басқарылатын mock арқылы тексеріледі; MP3 декодері мен ойнатқышы — браузердің өзінікі.
- `tests/fixtures/tone.mp3`: ffmpeg жасаған 440 Hz сынақ сигналы, **Azure сөйлеуі емес**.

## Жергілікті іске қосу және тексеру

Node.js 22+ және PATH ішіндегі `ffprobe` қажет.

```sh
npm ci
npx playwright install chromium firefox webkit
npm start
# http://127.0.0.1:4173
```

```sh
npm test
npm run test:browser
npm run worker:check
```

MP3 сервері қосылмайынша жергілікті бетте генерация қолжетімсіз болады. Браузерлік
тыңдау құрылғыда таңдалған тілдің дәл сол locale дауысы болғанда жұмыс істейді.
Қазақша дауыс жоқ болса, орысша дауыс қойылмайды.

## Құпиялық және қателер

Мәтін localStorage, KV немесе сервер логтарына жазылмайды. localStorage тек тексерілген
дауыс баптауларын сақтайды; белгісіз ескі өрістер алынып тасталады. UI тілін өзгерту мәтінді өзгертпейді.
`GET /api/voices` мәтін жібермейді. Azure-ға мәтін тек «Аудиофайл жасау» басылғанда жіберіледі.
Azure-дың өз деректерді өңдеу шарттары қолданылады; бұл жоба провайдердің сақтау саясатын өзгертпейді.

12 000 Unicode code point қабылданады. Мәтін, тыныс белгілері және бос орындар өзгеріссіз
бөліктерге бөлінеді; абзацтар SSML абзацтары ретінде беріледі. Бір сөз 2 000 таңбадан
ұзын болса, сөзді бөлудің орнына түсінікті қате көрсетіледі. UTF-8 емес файл редакторды алмастырмайды.

MP3 жүктеу толық `decodeAudioData` тексеруінен және media `canplay` оқиғасынан кейін ғана ашылады.
Болдырмау fetch-ті тоқтатады және ескі оқиғаларды жарамсыз етеді. Azure бастап кеткен
сұрауды толық тоқтатуға кепілдік жоқ; қолданылған/резервтелген квота қайтарылмайды.
Генерация, болдырмау және беттен шығу кезінде Blob URL мен AudioContext босатылады.

## Worker баптау және жариялау

**Ақылы тариф, S0, карта қосу немесе автоматты төлем қолданылмайды.**

1. Cloudflare Workers Free тарифін тексеріңіз; `npx wrangler login --use-keyring` арқылы кіріңіз.
2. Azure Speech ресурсының Overview / Pricing tier бетінде **F0** екенін тексеріңіз.
   Жаңа тіркелу карта не төлем сұраса, тоқтаңыз. Region мәнін ғана `AZURE_REGION` ішіне жазыңыз.
3. `npx wrangler kv namespace create LIMITS --config worker/wrangler.toml` жасаған namespace ID-ін конфигурацияға қойыңыз.
4. Кілтті тек жасырын терминал сұрауы арқылы енгізіңіз:

```sh
npx wrangler secret put AZURE_KEY --config worker/wrangler.toml
```

Кілтті чатқа, команда аргументіне, кодқа, git-ке немесе есепке жазбаңыз.
Жасырын енгізуді пайдаланушы орындайды. `.dev.vars*`, `.env*` және `.wrangler` gitignore ішінде.

5. `npm run worker:deploy`. `config.js` ішіндегі `window.SOILE_API` мәніне алынған HTTPS Worker origin-ін қойыңыз.
6. GitHub Pages: тек `rusyeat/soile`, `main` / root. Мақсатты URL: https://rusyeat.github.io/soile/.
7. Нақты F0 кілтімен `/api/voices` жауабынан `kk-KZ` дауыстарын тексеріңіз. UI тек сол жауаптан алынған
   стандартты Neural дауыстарын көрсетеді; HD, Dragon және Multilingual дауыстары енгізілмейді.
8. Ашық бетте қазақша мәтін → Azure MP3 → браузерде ойнату → жүктеу → `ffprobe` және қайта ойнату
   тізбегі өтпейінше сайт толық жарияланды деп есептелмейді.

## Тегін лимиттер және қорғаныс

- Azure F0: айына 500 000 Neural таңба, 60 секундта 20 TTS транзакциясы.
- Söile: айына ең көбі **450 000** таңба; консервативті есеп UTF-16 code unit бойынша.
- Бір IP-ге сағатына 10 генерация; бүкіл ресурсқа минутына 18 бөлікке дейін.
- Генерация алдында барлық бөліктің квотасы резервтеледі. KV қатесі болса Azure шақырылмайды.
- Бір isolate ішіндегі параллель сұраулар кезектеледі; KV-дің бір кілтке секундына бір жазу шегі сақталады.
- **KV бүкіл әлем бойынша атомарлы емес.** Әртүрлі Cloudflare орталықтарынан қатар келетін сұраулар
  есепті шамамен жүргізеді; бұл абсолютті ғаламдық квота кепілдігі емес. F0 тарифін қолмен тексеру қажет.
- Cloudflare KV Free: күніне 100 000 оқу, 1 000 жазу; бір генерация 3 counter жазуын қолданады.
  Басқа қолдануды есептемегенде, шамамен 333 генерация/күннен кейін KV жазу лимиті жетеді.
- Origin allow-list: тек `https://rusyeat.github.io`; Origin жоқ сұрау қабылданбайды.
  CORS — аутентификация емес: өз клиентін жазған адам Origin-ді қолдан жасай алады.
- HTTP JSON body: 128 000 byte; мәтін: 12 000 code point; бір Azure бөлігі: 2 000 code point.
- Azure сұрауына 25 секунд, толық синтезге 150 секунд, браузер генерациясына 180 секунд.
- Шығыс: `audio-24khz-48kbitrate-mono-mp3`; бірдей форматтағы бөліктер ретімен біріктіріледі.
- Жылдамдық 0,5–2×, биіктік 0,5–1,5×, дыбыс 0–100. Azure SSML-ге енгізіледі;
  браузерлік дауыстар бұл баптауларды өз мүмкіндігіне қарай қолданады.

Бастапқы brief-тегі 3 000 таңба шегі Microsoft кестесінде **Audio Content Creation tool** үшін берілген,
REST TTS шегі ретінде көрсетілмеген. Söile консервативті 2 000 таңбалы бөлуді сақтайды.

Ресми дереккөздер (2026-12-06 тексерілді):
[Azure бағасы](https://azure.microsoft.com/en-us/pricing/details/speech/),
[Azure квоталары](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits),
[SSML баптаулары](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-synthesis-markup-voice),
[voices/list REST](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech),
[KV лимиттері](https://developers.cloudflare.com/kv/platform/limits/),
[KV консистенттілігі](https://developers.cloudflare.com/kv/concepts/how-kv-works/).
