// Сквозной прогон партии через HTTP (для CI/ручной проверки).
// Запуск: node test/flow.mjs [BASE_URL]
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const solo = process.argv.includes('--solo');
const humansOnly = process.argv.includes('--humans');
const threePlusBot = process.argv.includes('--three-bot');
const threePeople = humansOnly || threePlusBot;
const A = '258627024', B = '734454018', ADMIN = '212979539';
// Использовать только на локальном сервере с вымышленным BOT_TOKEN.
import { createHmac } from 'node:crypto';
const token = process.env.TEST_BOT_TOKEN;
if (!token) throw new Error('Укажите TEST_BOT_TOKEN для локального тестового сервера');
const cookies = new Map();
async function cookieFor(uid) {
  if (cookies.has(uid)) return cookies.get(uid);
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: Number(uid), first_name: 'Тест' }) };
  const check = Object.entries(fields).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  const r = await fetch(BASE + '/api/auth', { method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({initData: new URLSearchParams({...fields, hash}).toString()}) });
  if (!r.ok) throw new Error('Ошибка тестовой авторизации: ' + r.status);
  const cookie = (await r.json()).session;
  cookies.set(uid, cookie);
  return cookie;
}
const api = async (p, b) => (await (await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await cookieFor(b.uid)}` }, body: JSON.stringify(b) })).json());
const frame = async (uid) => (await (await fetch(`${BASE}/api/frame`, {headers: {authorization: `Bearer ${await cookieFor(uid)}`}})).json()).frame;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const SUIT = c => c[0];
let fails = 0;
const check = (cond, msg) => { console.log(cond ? '✅' : '❌', msg); if (!cond) fails++; };

const h = await (await fetch(BASE + '/health')).json();
check(h.ok, 'сервер жив');

await api('/api/admin', { uid: ADMIN, cmd: 'reset' });
await api('/api/hello', { uid: A, name: 'Аня' });
await api('/api/hello', { uid: B, name: 'Боря' });
if (threePeople) await api('/api/hello', { uid: ADMIN, name: 'Вера' });
const duplicate = await api('/api/start', { uid: A, seats: [{ id: A }, { id: A }] });
check(!duplicate.ok, 'один человек не может занять два места');
const withoutHost = await api('/api/start', { uid: A, seats: [{ id: B }] });
check(!withoutHost.ok, 'создатель стола должен участвовать');
const seats = solo ? [{ id: A }] : threePeople ? [{ id: A }, { id: B }, { id: ADMIN }] : [{ id: A }, { id: B }];
const st = await api('/api/start', threePeople
  ? { uid: A, mode: 'online', withBot: !humansOnly }
  : { uid: A, mode: solo ? 'bot' : 'online', withBot: true });
check(st.ok && st.frame.game.n === seats.length + Number(!humansOnly), humansOnly ? 'стол на трёх людей без бота' : threePlusBot ? 'трое людей и бот' : solo ? 'стол на человека и бота' : 'стол на 2 + бот');
check(st.frame.game.seats.some(s => s.isBot) === !humansOnly, humansOnly ? 'бота нет за столом' : 'бот за столом');
check(st.frame.game.botSeat === (humansOnly ? null : st.frame.game.n - 1), 'место бота определено правильно');
const competing = await api('/api/start', {uid: B, mode:'bot'});
check(!competing.ok, 'нельзя перезаписать текущую партию');

for (const player of seats) await api('/api/ready', { uid: player.id });
await sleep(300);
let f = await frame(A);
check(f.game.phase === 'play', 'после «Готов» начинается игра');

let deals = 0;
for (let d = 0; d < 30; d++) {
  f = await frame(A);
  let g = f.game;
  if (!g || g.phase === 'over' || g.phase === 'dealEnd') break;
  let guard = 0;
  while (guard++ < 900) {
    f = await frame(A); g = f.game;
    if (g.phase === 'dealEnd' || g.phase === 'over') break;
    if (g.phase !== 'play') { await sleep(120); continue; }
    const seat = g.turn;
    const info = g.seats[seat];
    if (info.isBot) { await sleep(320); continue; }
    const uid = info.id;
    const g2 = (await frame(uid)).game;
    const hand = g2.hands[g2.mySeat];
    if (!g2.current) {
      const suit = SUIT(hand[0]);
      const r = await api('/api/lead', { uid, cards: hand.filter(c => SUIT(c) === suit).slice(0, 2) });
      if (!r.ok) { console.log('  lead error:', r.error); break; }
    } else {
      const base = g2.current.best ? g2.current.best.cards : g2.current.lead.cards;
      const need = Math.min(base.length, hand.length);
      const variants = [];
      const rec = (i, cur) => { if (i === need) return variants.push([...cur]); for (const c of hand) { if (cur.includes(c)) continue; cur.push(c); rec(i + 1, cur); cur.pop(); } };
      rec(0, []);
      let done = false;
      for (const cards of variants) { const r = await api('/api/respond', { uid, cards, mode: 'beat' }); if (r.ok) { done = true; break; } }
      if (!done) {
        const r = await api('/api/respond', { uid, cards: hand.slice(0, need), mode: 'pass' });
        if (!r.ok) { console.log('  pass error:', r.error); break; }
      }
    }
  }
  f = await frame(A); g = f.game;
  if (g.phase === 'dealEnd') {
    deals++;
    const dr = g.dealResult;
    const sumOk = dr.penalties.every(p => [0, 2, 4, 6].includes(p));
    check(sumOk, `сдача ${g.deal}: штрафы ${JSON.stringify(dr.penalties)} очки ${JSON.stringify(dr.points)}`);
    const r = await api('/api/next', { uid: A });
    if (!r.ok) { console.log('  next error:', r.error); break; }
  } else if (g.phase === 'over') {
    check(!!g.final, 'партия завершена, есть финал');
    break;
  }
}
check(deals >= 1, `сыграно сдач: ${deals}`);
f = await frame(A);
check(f.game?.phase === 'over', 'партия дошла до финала');
check(humansOnly ? f.bot.deals === 0 : f.bot.deals >= 1, humansOnly ? 'бот не обучался в партии без бота' : `бот получил опыт: ${f.bot.xp} XP, сдач ${f.bot.deals}`);
if (f.game?.phase === 'over') {
  const botDeals = f.bot.deals;
  const fresh = await api('/api/start', {uid: A, mode: 'bot'});
  check(fresh.ok && fresh.frame.game.score.every(score => score === 0), 'новая партия начинает счёт с нуля');
  check(fresh.frame.bot.deals === botDeals, 'обучение бота сохранилось');
}
console.log(fails ? `\n${fails} проверок упало` : '\nВсё хорошо 🎉');
process.exit(fails ? 1 : 0);
