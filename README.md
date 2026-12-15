# 🃏 Буркозёл-клуб

Telegram Mini App для игры в **буркозла** на 2–4 игроков: люди и, по желанию, обучаемый бот **Бруня 🐐**.
Cloudflare Workers + Durable Object, бесплатный тариф.

## Скорейший запуск

```powershell
cd burkozel-club
npx wrangler login                                            # один раз, откроется браузер
npx wrangler secret put BOT_TOKEN                             # токен от @BotFather
npx wrangler secret put WEBHOOK_SECRET                         # любое длинное слово
npx wrangler deploy
```

Затем откройте
`https://burkozel-club.<ваш-поддомен>.workers.dev/setup?key=<WEBHOOK_SECRET>`
— страница сама поставит вебхук и кнопку «Играть».

И в @BotFather: `/mybots` → бот → **Bot Settings** → **Configure Mini App** →
**Enable Mini App** → `https://burkozel-club.<поддомен>.workers.dev/app`.

В группе напишите `/козёл` или `/kozel` — бот пришлёт кнопку запуска игры.
Для кириллического варианта выключите Privacy Mode через BotFather (`/setprivacy` → Disable), затем при необходимости удалите бота из группы и добавьте заново. Кнопка запуска требует включённого главного Mini App.

Полная инструкция со всеми тонкостями — **[ИНСТРУКЦИЯ.md](ИНСТРУКЦИЯ.md)**.

## Что умеет

- 🎴 Настоящий буркозёл: 36 карт, Т > 10 > К > Д > В > 9 > 8 > 7 > 6, взятки 1–4 картами.
- 🧩 Комбинации: Бура, 4 конца, Москва, Молодка — вне очереди, с приоритетом.
- 🧮 Очки за сдачу 0/2/4/6 и партия до 12 штрафных, дележ банка.
- 🐐 Бот Бруня обучается в фоновом режиме после сдач.
- 👥 Общий клуб: игра с Бруней или со всеми друзьями онлайн, с ботом или без. Доступ по подтверждённым Telegram ID.
- ⚡ Живой стол через SSE, автоход по таймауту, всё состояние в Durable Object.

## Разработка

```bash
npm install
npm run dev      # для входа нужен запуск через Telegram Mini App
npm test         # тесты правил и бота
npm run cards    # перегенерация дефолтных карт в public/cards
```

### Свои карты

Положите 36 файлов в `public/cards/` с именами
`spades_6 … hearts_10 … diamonds_K … clubs_A` (SVG или PNG) и `back.svg`,
затем `npx wrangler deploy`. Подробнее — в `ИНСТРУКЦИЯ.md`, раздел «Заменить карты».

## Структура

| Файл | Что делает |
|---|---|
| `src/worker.js` | роутинг: статика, `/api/*`, `/tg/webhook`, `/setup` |
| `src/club.js` | Durable Object: стол, игроки, SSE-поток, таймеры |
| `src/game.js` | движок буркозла (чистые функции) |
| `src/bot.js` | стратегия бота и обучение |
| `src/cards.js` | старшинство, очки, колода |
| `src/telegram.js` | вебхук и команды Telegram |
| `public/app.js` | клиент Mini App |
