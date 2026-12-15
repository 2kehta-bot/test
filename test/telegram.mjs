import assert from 'node:assert/strict';
import { handleTelegram } from '../src/telegram.js';

const originalFetch = globalThis.fetch;
let sent;
globalThis.fetch = async (url, options) => {
  assert.match(String(url), /\/sendMessage$/);
  sent = JSON.parse(options.body);
  return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
};
try {
  const request = new Request('https://example.com/tg/webhook?s=secret', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: { text: '/start', chat: { id: 1, type: 'private' }, from: { id: 1, first_name: '<Игрок>' } } }),
  });
  const response = await handleTelegram(request, { BOT_TOKEN: 'test-token', WEBHOOK_SECRET: 'secret', BOT_NAME: 'Бруня' });
  assert.equal(response.status, 200);
  assert.match(sent.text, /Бруня/);
  assert.match(sent.text, /&lt;Игрок&gt;/);
  assert.doesNotMatch(sent.text, /дроч|гранд/i);
  assert.equal(sent.reply_markup.inline_keyboard[0][0].web_app.url, 'https://example.com/app');
  console.log('Приветствие и кнопка Telegram проверены');
} finally {
  globalThis.fetch = originalFetch;
}
