import assert from 'node:assert/strict';
import { handleTelegram } from '../src/telegram.js';

const originalFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (url, options) => {
  calls.push({ url: String(url), body: JSON.parse(options.body) });
  return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
};
const env = { BOT_TOKEN: 'test-token', WEBHOOK_SECRET: 'secret', BOT_NAME: 'Бруня' };
async function update(text, chatType = 'supergroup', extra = {}) {
  const request = new Request('https://example.com/tg/webhook?s=secret', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: { text, chat: { id: -100, type: chatType }, from: { id: 1, first_name: '<Игрок>' }, ...extra } }),
  });
  const response = await handleTelegram(request, env);
  assert.equal(response.status, 200);
}
try {
  await update('/start', 'private');
  let sent = calls.at(-1).body;
  assert.match(sent.text, /Бруня/);
  assert.match(sent.text, /&lt;Игрок&gt;/);
  assert.doesNotMatch(sent.text, /дроч|гранд/i);
  assert.equal(sent.reply_markup.inline_keyboard[0][0].web_app.url, 'https://example.com/app');

  for (const command of ['/козёл', '/Козел', '/kozel', '/kozel@Brunkozel_bot', '/козёл@Brunkozel_bot', '#буркозёл', '/burkozel']) {
    const before = calls.length;
    await update(command, 'supergroup', { message_thread_id: 42 });
    assert.equal(calls.length, before + 1, `${command} должен вызвать отправку`);
    const call = calls.at(-1);
    assert.match(call.url, /\/sendMessage$/);
    sent = call.body;
    assert.equal(sent.chat_id, -100);
    assert.equal(sent.message_thread_id, 42);
    assert.match(sent.text, /&lt;Игрок&gt;/);
    assert.deepEqual(sent.reply_markup.inline_keyboard[0][0], {
      text: '🃏 Открыть игру', url: 'https://t.me/Brunkozel_bot?startapp',
    });
  }
  const count = calls.length;
  await update('/kozel@OtherBot');
  await update('/козёл@OtherBot');
  await update('/козёлок');
  assert.equal(calls.length, count, 'чужие команды и другие слова игнорируются');

  await update('/kozel', 'private');
  assert.equal(calls.at(-1).body.reply_markup.inline_keyboard[0][0].web_app.url, 'https://example.com/app');
  console.log('Приветствие, команды группы и кнопки Telegram проверены');
} finally {
  globalThis.fetch = originalFetch;
}
