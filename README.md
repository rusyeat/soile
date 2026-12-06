# Söile — мәтінге дауыс беріңіз

Қазақша / русский / English text-to-speech.
- `index.html`, `config.js` — статический сайт (GitHub Pages).
- `worker/` — Cloudflare Worker: Azure Speech (Free F0). Ключ только в секретах.

## Почему нет ElevenLabs
Официальные OEM-условия ElevenLabs (п. 2.B) прямо запрещают тарифам Free/Starter/Creator/Pro предоставлять сервис
другим пользователям через свой продукт. Публичный сайт с общим ключом — это нарушение. Атрибуция ("elevenlabs.io" в названии)
этого не снимает. Включать ElevenLabs можно только после письменного разрешения ElevenLabs или на тарифе Business entity (платный).

## 1. Azure Speech (бесплатный F0)
1. Azure Portal → Create resource → **Speech**, тариф **Free F0** (не S0).
2. Запомните **Region** и **Key 1**.
3. F0: 0,5 млн символов/мес, 20 запросов/мин, до 3000 символов текста на запрос (Worker режет на куски по 2000).

## 2. Cloudflare Worker
```bash
cd worker
npx wrangler login
npx wrangler kv namespace create LIMITS     # вставьте id в wrangler.toml
# в wrangler.toml: AZURE_REGION, ALLOWED_ORIGIN=https://rusyeat.github.io
npx wrangler secret put AZURE_KEY
npx wrangler deploy
```

## 3. Сайт
1. В `config.js` вставьте адрес Worker.
2. GitHub Pages: Settings → Pages → branch `main` / root. Сайт: `https://rusyeat.github.io/soile/`.

## Лимиты защиты
10 генераций/час на IP, Azure ≤ 450 000 символов/мес. Счётчики в KV приблизительные.

## Проверка
`<worker>/api/voices` должен вернуть голоса `kk-KZ`. Если их нет, сайт покажет «нет голоса» и не подставит русский.
