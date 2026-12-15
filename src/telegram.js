// ─────────────────────────────────────────────────────────────
//  Telegram: вебхук, /start, /козёл, /kozel, /burkozel, /help
// ─────────────────────────────────────────────────────────────

export async function handleTelegram(request, env) {
  const url = new URL(request.url);
  const secret = env.WEBHOOK_SECRET || '';
  if (secret && url.searchParams.get('s') !== secret) {
    return new Response('forbidden', { status: 403 });
  }
  if (request.method !== 'POST') return new Response('ok');
  let update;
  try { update = await request.json(); } catch { return new Response('ok'); }

  const token = env.BOT_TOKEN;
  if (!token) return new Response('ok');
  const api = (method, body) =>
    fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).then((r) => r.json()).catch(() => null);

  const appUrl = `${url.origin}/app`;
  // Кнопки web_app допускаются только в личном чате с ботом. Для групп
  // используем обычную ссылку на главное Mini App в Telegram.
  const miniAppLink = 'https://t.me/Brunkozel_bot?startapp';

  try {
    const msg = update.message;
    if (msg && msg.text) {
      const chatId = msg.chat.id;
      const text = msg.text.trim();
      const from = msg.from || {};
      const name = [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || 'Игрок';
      const uid = from.id;

      if (/^\/start/i.test(text)) {
        const payload = text.split(' ')[1] || '';
        if (msg.chat.type === 'private') {
          await api('sendMessage', {
            chat_id: chatId,
            text:
              `🃏 <b>Буркозёл</b>\n\n` +
              `Твой ID: <code>${uid}</code>\n` +
              `Тебя зовут: <b>${escapeHtml(name)}</b>\n\n` +
              `Жми кнопку — и за стол. Играй с друзьями и ботом ${escapeHtml(env.BOT_NAME || 'Бруня')} 🐐.\n\n` +
              `<i>От 2 до 4 игроков: друзья и, по желанию, бот. Правила — в самой игре.</i>`,
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [[{ text: '🃏 Открыть клуб', web_app: { url: appUrl + (payload ? `?inv=${encodeURIComponent(payload)}` : '') } }]],
            },
          });
        }
        return new Response('ok');
      }

      if (/^\/(help|pravila|rules)/i.test(text)) {
        await api('sendMessage', {
          chat_id: chatId,
          text: RULES,
          parse_mode: 'HTML',
        });
        return new Response('ok');
      }

      // Кириллица не поддерживается Telegram как зарегистрированная команда,
      // поэтому /козёл приходит как обычное сообщение при отключённом privacy mode.
      const groupCommand = text.match(/^\/(коз[её]л|kozel)(?:@([a-z0-9_]+))?(?:\s|$)/i);
      const mentionedOtherBot = groupCommand?.[2] && groupCommand[2].toLowerCase() !== 'brunkozel_bot';
      const legacyCall = /^#?(буркоз[её]л|burkozel|бура)/i.test(text) || /^\/burkozel(?:@brunkozel_bot)?(?:\s|$)/i.test(text);
      if (!mentionedOtherBot && (groupCommand || legacyCall)) {
        const group = msg.chat.type === 'group' || msg.chat.type === 'supergroup';
        const button = group
          ? { text: '🃏 Открыть игру', url: miniAppLink }
          : { text: '🃏 Открыть игру', web_app: { url: appUrl } };
        await api('sendMessage', {
          chat_id: chatId,
          ...(msg.message_thread_id ? { message_thread_id: msg.message_thread_id } : {}),
          text: `🃏 <b>${escapeHtml(name)}</b> зовёт за стол в буркозла!`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[button]] },
        });
        return new Response('ok');
      }
    }

    // нажатие кнопки меню и прочее — молча ок
  } catch (e) {
    // никогда не даём Telegram ретраить бесконечно
  }
  return new Response('ok');
}

const RULES = `<b>Правила буркозла</b>

Колода 36 карт, по 4 карты на игрока. Вскрывается козырь.

<b>Старшинство:</b> Т &gt; 10 &gt; К &gt; Д &gt; В &gt; 9 &gt; 8 &gt; 7 &gt; 6
<b>Очки:</b> Т=11, 10=10, К=4, Д=3, В=2, младшие — 0

<b>Ход:</b> заходишь одной, двумя или тремя картами <i>одной масти</i>. Все по очереди кладут столько же карт. Кто побил последним — забирает взятку. Не побил никто — забирает заходивший.

<b>Комбинации</b> (выкладываются вне очереди):
• <b>Бура</b> — 4 козыря
• <b>4 конца</b> — 4 туза или 4 десятки
• <b>Москва</b> — 3 туза, один козырный
• <b>Молодка</b> — 4 карты одной масти

<b>Счёт за сдачу:</b>
• 0 — кто взял <i>больше всех</i> очков
• 2 — кто взял больше 31
• 4 — кто взял от 0 до 31
• 6 — кто не взял ни одного очка

Партия идёт до 12 штрафных. Кто набрал 12 — проиграл. Банк делится: чем меньше штрафа, тем больше доля.`;

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
