// ─────────────────────────────────────────────────────────────
//  Cloudflare Worker «Буркозёл-клуб»
//  • раздаёт статику миниэппа (ASSETS)
//  • вебхук Telegram
//  • Durable Object «Club» — единственный сервер стола,
//    состояние + SSE-поток + таймеры бота
// ─────────────────────────────────────────────────────────────

import { Club } from './club.js';
import { handleTelegram } from './telegram.js';

export { Club };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    try {
      if (url.pathname === '/api/frame' || url.pathname === '/api/stream') {
        return clubStub(env, 'main').fetch(request);
      }
      if (url.pathname.startsWith('/api/')) {
        return clubStub(env, 'main').fetch(request);
      }
      if (url.pathname === '/setup') {
        return setupPage(request, env);
      }
      if (url.pathname === '/health') {
        return json({ ok: true, name: 'burkozel', time: new Date().toISOString() });
      }
      if (url.pathname.startsWith('/tg/')) {
        return handleTelegram(request, env);
      }
      // статика
      return env.ASSETS.fetch(request);
    } catch (e) {
      return json({ error: String(e && e.message ? e.message : e) }, 500);
    }
  },
};

function clubStub(env, name) {
  const id = env.CLUB.idFromName(name);
  return env.CLUB.get(id);
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

async function setupPage(request, env) {
  const url = new URL(request.url);
  const key = url.searchParams.get('key') || '';
  const secret = env.WEBHOOK_SECRET || '';
  // Без секрета и правильного ключа нельзя менять настройки Telegram.
  if (!secret || key !== secret) {
    return html('<h2>Доступ запрещён</h2><p>Проверьте WEBHOOK_SECRET и ключ в адресе.</p>', 403);
  }
  const miniAppUrl = `${url.origin}/app`;
  const results = {};
  const base = `https://api.telegram.org/bot${env.BOT_TOKEN}`;
  if (!env.BOT_TOKEN) {
    return html(`<h2>❌ Не задан BOT_TOKEN</h2><p>Выполните: <code>npx wrangler secret put BOT_TOKEN</code>, затем откройте /setup снова.</p>`);
  }
  // ставим вебхук (если есть секрет — подписываем им URL)
  const hook = `${url.origin}/tg/webhook${secret ? '?s=' + secret : ''}`;
  try {
    const r = await fetch(`${base}/setWebhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: hook,
        allowed_updates: ['message', 'callback_query', 'chat_member', 'my_chat_member'],
        drop_pending_updates: true,
      }),
    });
    results.setWebhook = await r.json();
  } catch (e) {
    results.setWebhook = { ok: false, error: String(e) };
  }
  try {
    const r = await fetch(`${base}/setChatMenuButton`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        menu_button: { type: 'web_app', text: '🃏 Играть', web_app: { url: miniAppUrl } },
      }),
    });
    results.setChatMenuButton = await r.json();
  } catch (e) {
    results.setChatMenuButton = { ok: false, error: String(e) };
  }
  try {
    const r = await fetch(`${base}/setMyCommands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        commands: [
          { command: 'start', description: 'Открыть клуб' },
          { command: 'burkozel', description: 'Позвать всех за стол' },
          { command: 'help', description: 'Правила' },
        ],
      }),
    });
    results.setMyCommands = await r.json();
  } catch (e) {
    results.setMyCommands = { ok: false, error: String(e) };
  }
  try {
    results.getMe = await (await fetch(`${base}/getMe`)).json();
  } catch (e) {
    results.getMe = { ok: false };
  }
  const ok = results.setWebhook && results.setWebhook.ok;
  return html(`<!doctype html><html lang="ru"><meta charset="utf-8">
<title>Буркозёл — setup</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;background:#122;color:#eee}
code,pre{background:#0a1a1a;padding:2px 6px;border-radius:6px;color:#7fe}
pre{padding:14px;overflow:auto}.ok{color:#7f7}.bad{color:#f88}a{color:#7cf}</style>
<h1>🃏 ${ok ? 'Готово' : 'Проверьте настройки'}</h1>
<p>Вебхук: <b class="${ok ? 'ok' : 'bad'}">${ok ? 'подключён' : 'НЕ подключён'}</b></p>
<p>Адрес миниэппа: <code>${miniAppUrl}</code></p>
<p>Не забудьте: <b>@BotFather → ваш бот → Bot Settings → Configure Mini App → Enable Mini App → ${miniAppUrl}</b>.</p>
<pre>${escapeHtml(JSON.stringify(results, null, 2))}</pre>
<p><a href="/app">Открыть игру →</a></p>`);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
