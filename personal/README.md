# Söile Personal — ElevenLabs

Тек аккаунт иесінің жеке, коммерциялық емес қолдануына арналған бөлек Worker (`soile-personal`).
Бұл нұсқа ElevenLabs қызметін басқа адамдарға ұсынуға арналмаған. Жария Azure Worker бөлек қалады.

## Құпия деректер

Cloudflare Worker Settings → Variables and Secrets ішіне екі **Secret** енгізіледі:

- `ELEVENLABS_API_KEY`: пайдаланушының ElevenLabs кілті. Қажетті мүмкіндіктер: TTS, Voices/Models read және User/Subscription read.
- `PERSONAL_PASSWORD`: тек осы жеке сайтқа арналған кемінде 20 таңбалы жаңа құпиясөз. API кілтін құпиясөз ретінде қолданбаңыз.

Кілт пен құпиясөз чатқа, кодқа, жергілікті файлға, GitHub-қа немесе журналға енгізілмейді.
Оларды Cloudflare құпия өрістеріне пайдаланушы өзі тереді. Екі Secret сақталған соң Deploy орындалады.

Терминалдағы жасырын енгізу баламасы:

```sh
npx wrangler secret put ELEVENLABS_API_KEY --config personal/wrangler.toml
npx wrangler secret put PERSONAL_PASSWORD --config personal/wrangler.toml
```

## Генерация

- `eleven_v3` ғана, `kk`, `ru`, `en` тілдері нақты models жауабымен тексеріледі.
- Тек аккаунт endpoint-і қайтарған `premade` дауыстар көрсетіледі; library/community дауыстары алынбайды.
- Әр генерацияның алдында нақты тариф пен қалған кредит сұралады. Тек **Free** және қосымша төлем өшірілген жағдай қабылданады.
- Ең көбі 10 000 кредиттік жеке резерв. Бұл шек автоматты ай сайын жаңартылмайды; қате/болдырмау кезінде резерв қайтарылмайды.
- Бір IP-ге сағатына 10 генерация әрекеті; login үшін сағатына 5 әрекет.
- KV әртүрлі орталықтарда атомарлы емес, сондықтан жергілікті резерв абсолютті ғаламдық кепілдік емес.
  Қатаң ақылы шығын шекарасы — провайдердің Free тарифі, өшірулі overage және кілтке қойылатын credit quota.
  ElevenLabs кілтінің credit quota өрісін де 10 000 немесе одан төмен мәнге қойыңыз.
- 12 000 таңбалы редактор сақталған; мәтін қалған кредиттен ұзын болса, генерация басталмайды.
- Бөліктер 2 000 code point, сөздер мен Unicode бұзылмайды. Шығыс `mp3_44100_128`.
- Жылдамдық/биіктік серверге қолданылмайды; интерфейсте өшіріледі. Volume тек ойнатқышқа әсер етеді.
- Толық браузерлік декодтау мен media тексеруінен кейін ғана жүктеу ашылады.
- Файл атауы `soile-elevenlabs.io-YYYY-MM-DD.mp3`, ойнатқыш жанында `Generated with elevenlabs.io` белгісі бар.
- Free тарифінде провайдердің жеке сақтау/тарих саясаты қолданылады; enterprise zero-retention сұралмайды.

## Жеке кіру

Барлық static assets және API аутентификациядан өтеді. `run_worker_first = true` болғандықтан assets
Worker тексерісін айналып өтпейді. Құпиясөзді HMAC арқылы салыстыру, 8 сағаттық қолтаңбалы
`__Host-` Secure/HttpOnly/SameSite=Strict cookie, origin-ге байлау, login rate limit және POST Origin тексеруі бар.
Cookie браузердің қорғалған session сақтауында ғана; API кілті браузерге берілмейді.
Құпиясөзді ауыстыру ескі сессияларды жарамсыз етеді. Құпиясөзді басқа адамдарға бермеңіз.

## Жинау және тексеру

```sh
npm test
npx playwright test
npm run personal:check
npm run personal:deploy
```

Тестілеуде провайдер мен кілт — mock; дыбыс — нақты MP3 сынақ сигналы. Жеке browser тесті
Playwright route.fulfill шектеуіне байланысты 303 redirect-ті cookie сақталатын meta refresh арқылы
тасымалдайды; нақты Worker 303 жауабы unit tests-та бөлек тексеріледі.

2026-12-06: нақты жарияланған жеке URL-де 303 login → Eleven v3 → қазақша/орысша/ағылшынша MP3 →
браузерде decode/play → download тексерісі өтті. 21 premade дауыс қайтарылды. Үш жүктелген файлды
`ffprobe` MP3, 44 100 Hz, mono деп растады. Адам тыңдап, айтылым сапасын бағалаған жоқ.
1280/375 px көріністері көлденең скроллсыз тексерілді. Нақты нәтижелер: [VERIFICATION.md](../VERIFICATION.md).

Үш қысқа сынақ 167 бірлік резервтеді; интерфейстегі сақтық шегі — 9 833. Провайдердің нақты кредит
есебі модельге байланысты және кешігіп жаңаруы мүмкін. Резерв автоматты ай сайын жаңартылмайды.

## Уақытша қолдануды аяқтау

ElevenLabs кілтін сол аккаунтта өшіріңіз немесе Worker ішіндегі Secret-ті алып тастаңыз.
Worker Secrets құпиясының мәнін интерфейс кері көрсетпейді. Есепте тек Secret атаулары мен тест нәтижелері болады.

Ресми API анықтамасы:
[subscription](https://elevenlabs.io/docs/api-reference/user/subscription/get),
[voices](https://elevenlabs.io/docs/api-reference/voices/search),
[TTS](https://elevenlabs.io/docs/api-reference/text-to-speech/convert).
