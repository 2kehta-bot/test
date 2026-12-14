// ─────────────────────────────────────────────────────────────
//  Буркозёл — клиент миниэппа
// ─────────────────────────────────────────────────────────────

const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANKS = { 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const FILE = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const SUITNAME = { S: 'пики', H: 'червы', D: 'бубны', C: 'трефы' };
const COMBO_NAME = { bura: 'Бура', fourEnds: '4 конца', moskva: 'Москва', molodka: 'Молодка' };

const S = {
  me: null,
  frame: null,
  selected: [],
  busy: false,
  es: null,
  ver: 0,
  sheet: null,
  trickFlash: null,
  localBotTrain: null,
};

// ── Telegram init ───────────────────────────────────────────
function tgInit() {
  if (tg) {
    try {
      tg.ready();
      tg.expand();
      if (tg.setHeaderColor) tg.setHeaderColor('#0b1f1c');
      if (tg.setBackgroundColor) tg.setBackgroundColor('#0b1f1c');
      if (tg.enableClosingConfirmation) tg.enableClosingConfirmation();
    } catch {}
  }
}

function myId() {
  const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  if (u && u.id) return String(u.id);
  // локальный запуск: id из URL (?uid=) или сохранённый
  const q = new URLSearchParams(location.search);
  if (q.get('uid')) return q.get('uid');
  let saved = localStorage.getItem('bz_uid');
  if (!saved) {
    saved = prompt('Telegram не открылся. Введите ваш Telegram ID (цифры):', '212979539') || '212979539';
    localStorage.setItem('bz_uid', saved.trim());
  }
  return saved.trim();
}

function myName() {
  const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  if (u) return [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || 'Игрок';
  return localStorage.getItem('bz_name') || 'Игрок';
}

function myPhoto() {
  const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  return (u && u.photo_url) || '';
}

// ── API ─────────────────────────────────────────────────────
async function api(action, body = {}) {
  const r = await fetch(`/api/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ uid: S.me, ...body }),
  });
  let j;
  try { j = await r.json(); } catch { j = { ok: false, error: 'Сеть' }; }
  if (j.frame) applyFrame(j.frame);
  if (!j.ok && j.error) toast(j.error);
  if (j.denied) showGate(j.denied);
  return j;
}

function applyFrame(f) {
  if (!f) return;
  S.frame = f;
  if (f.v) S.ver = f.v;
  if (f.bot && f.bot.name) localStorage.setItem('bz_bot', f.bot.name);
  render();
}

// ── SSE ─────────────────────────────────────────────────────
function connect() {
  if (S.es) { try { S.es.close(); } catch {} }
  const es = new EventSource(`/api/stream?uid=${encodeURIComponent(S.me)}`);
  S.es = es;
  es.onmessage = (e) => {
    let d;
    try { d = JSON.parse(e.data); } catch { return; }
    if (d.init && d.frame) { applyFrame(d.frame); return; }
    if (d.ping && d.frame) { applyFrame(d.frame); return; }
    if (d.state === 'changed' && d.v !== S.ver) {
      // подтягиваем свой кадр (с приватной рукой)
      fetch(`/api/frame?uid=${encodeURIComponent(S.me)}`)
        .then((r) => r.json())
        .then((x) => { if (x.frame) applyFrame(x.frame); })
        .catch(() => {});
    }
  };
  es.onerror = () => {
    try { es.close(); } catch {}
    setTimeout(connect, 2500);
  };
}

// ── утилиты ─────────────────────────────────────────────────
let toastT = null;
function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 2600);
}

function showGate(text) {
  const el = document.getElementById('gate');
  el.innerHTML = `<div class="box">
    <div style="font-size:40px">🔒</div>
    <h2>Клуб закрыт</h2>
    <p class="muted">${esc(text)}</p>
    <p class="tiny muted">Ваш ID: <code>${esc(S.me)}</code></p>
    ${S.frame && S.frame.isAdmin ? `<button class="btn primary" onclick="window.__openAdmin()">Открыть админку</button>` : ''}
  </div>`;
  el.classList.remove('hidden');
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function parseCard(id) {
  if (!id) return null;
  const s = id[0];
  const label = id.slice(1);
  const r = Object.keys(RANKS).find((k) => RANKS[k] === label);
  return { id, s, r: Number(r), label };
}

function cardEl(id, opts = {}) {
  const c = parseCard(id);
  if (!c) return '';
  const cls = ['card', opts.size || '', opts.cls || ''].filter(Boolean).join(' ');
  const style = opts.style ? ` style="${opts.style}"` : '';
  return `<div class="${cls}" ${style} data-card="${id}" data-suit="${c.s}" data-rank="${c.r}" title="${RANKS[c.r]}${SUIT[c.s]}"></div>`;
}

function cardBg(id) {
  const c = parseCard(id);
  if (!c) return '';
  return `background-image:url('/cards/${FILE[c.s]}_${c.label}.svg')`;
}

function pts(cards) {
  const P = { 14: 11, 10: 10, 13: 4, 12: 3, 11: 2 };
  return (cards || []).reduce((n, id) => n + (P[parseCard(id).r] || 0), 0);
}

function avatar(p, size = '') {
  if (p && p.photo) return `<div class="avatar ${size}"><img src="${esc(p.photo)}" alt=""></div>`;
  const nm = (p && p.name) || '?';
  return `<div class="avatar ${size}">${esc(nm.trim()[0] || '?').toUpperCase()}</div>`;
}

// ── рендер ──────────────────────────────────────────────────
function render() {
  const f = S.frame;
  const root = document.getElementById('app');
  if (!f) {
    root.innerHTML = `<div class="panel center muted">Соединяемся с клубом…</div>`;
    return;
  }
  if (f.denied) { showGate(f.denied); return; }
  const g = f.game;
  const parts = [];
  parts.push(topbar(f));
  if (!g) {
    parts.push(lobby(f));
  } else {
    parts.push(table(g, f));
  }
  parts.push(botPanel(f));
  if (S.sheet) parts.push(sheet(f));
  root.innerHTML = parts.join('');
  paintCards();
  bind();
  tickProgress();
}

function topbar(f) {
  const g = f.game;
  return `<div class="top">
    <div class="brand">
      <div class="logo">🐐</div>
      <div>Буркозёл<small>клуб закрытый · ${f.allowedCount} мест в списке</small></div>
    </div>
    <div class="spacer"></div>
    <button class="iconbtn" data-act="rules" title="Правила">📖</button>
    ${f.isAdmin ? `<button class="iconbtn" data-act="admin" title="Админка">★</button>` : ''}
    <button class="iconbtn" data-act="refresh" title="Обновить">⟳</button>
  </div>`;
}

function lobby(f) {
  const others = f.players.filter((p) => p.id !== S.me);
  return `<div class="panel">
    <h3>Клуб</h3>
    <p class="small muted" style="margin-top:-2px">За столом: вы, до двух друзей и <b style="color:#b9f3c9">${esc(f.bot.name)}</b> 🐐 — его можно надрочить до «Гранда».</p>
    <h4 class="tiny muted" style="letter-spacing:.1em;text-transform:uppercase;margin:14px 0 6px">Кто в клубе</h4>
    <div class="row wrap" style="gap:6px">
      ${[S.me, ...others.map((o) => o.id)].map((id) => {
        const p = id === S.me ? { id: S.me, name: myName(), photo: myPhoto() } : others.find((o) => o.id === id) || { id, name: id };
        return `<span class="tagpill" style="padding:5px 9px;font-size:12px">${avatar(p)} ${esc(p.name)}${id === S.me ? ' (вы)' : ''}</span>`;
      }).join('')}
    </div>
    <div class="row" style="margin-top:16px">
      <button class="btn primary grow" data-act="startSheet">Накрыть стол</button>
      <button class="btn ghost" data-act="invite">Позвать</button>
    </div>
    <p class="tiny muted" style="margin:10px 0 0">Стол на 2 или 3 человек + бот. Сначала выбираем состав, потом раздаём.</p>
  </div>`;
}

function table(g, f) {
  const botSeat = g.botSeat;
  const mySeat = g.mySeat;
  const seats = g.seats || [];
  const isMyTurn = g.phase === 'play' && g.turn === mySeat && mySeat >= 0;
  const turnName = seats[g.turn] ? seats[g.turn].name : '—';

  const out = [];
  // счёт
  out.push(`<div class="scorebar">
    ${seats.map((s, i) => {
      const sc = g.score[i] || 0;
      const cls = i === mySeat ? 'me' : s.isBot ? 'bot' : '';
      return `<div class="pill ${cls}">
        ${avatar(s)}
        <div style="min-width:0">
          <div class="nm">${esc(s.name)}${s.isBot ? ' 🐐' : ''}</div>
          <div class="tiny muted">${g.taken && g.taken[i] ? g.taken[i].points + ' очк.' : '0 очк.'}</div>
        </div>
        <div class="sc ${sc >= 8 ? 'hot' : ''}">${sc}</div>
      </div>`;
    }).join('')}
  </div>`);

  // стол
  out.push(`<div class="table">`);
  // козырь + колода
  out.push(`<div class="trumpbox">
    <div class="cardsrow">
      ${g.trumpCard
        ? `<div style="position:relative">${cardEl(g.trumpCard, { size: 'sm' })}<span class="tagpill" style="position:absolute;bottom:-4px;left:50%;transform:translateX(-50%);font-size:10px">козырь</span></div>`
        : `<div class="tagpill" style="padding:6px 10px">Козырь ${SUIT[g.trump]} ${SUITNAME[g.trump]}</div>`}
      <div class="card sm back" style="margin-left:-16px"></div>
    </div>
    <div class="spacer"></div>
    <div class="small muted mono">колода: ${g.deckLeft}</div>
    <div class="small muted">сдача ${g.deal}</div>
  </div>`);

  // места
  out.push(`<div class="seats">`);
  seats.forEach((s, i) => {
    const isTurn = g.phase === 'play' && g.turn === i;
    const cnt = g.handSizes ? g.handSizes[i] : 0;
    const isWinner = g.lastTrick && g.lastTrick.winner === i && !g.current;
    out.push(`<div class="seatcard ${isTurn ? 'turn' : ''} ${isWinner ? 'winner' : ''}">
      <div class="seatmo ${s.isBot ? 'bot' : ''}">${s.isBot ? '🐐' : (s.photo ? `<img src="${esc(s.photo)}">` : esc((s.name || '?')[0].toUpperCase()))}</div>
      <div class="who">
        <b>${esc(s.name)}${i === mySeat ? ' ·вы' : ''}</b>
        <span>${isTurn ? '🎯 ходит' : `карт: ${cnt}`}${g.taken && g.taken[i] ? ` · ${g.taken[i].points} очк` : ''}</span>
      </div>
    </div>`);
  });
  out.push(`</div>`);

  // взятка на столе
  out.push(`<div class="trick">`);
  if (g.current) {
    const cur = g.current;
    const base = cur.best ? cur.best : cur.lead;
    cur.order.forEach((step) => {
      const seat = seats[step.seat];
      const isBest = base.seat === step.seat;
      out.push(`<div class="trickrow ${isBest ? 'isbest' : ''}">
        <div class="lbl">${esc(seat ? seat.name : '')}</div>
        <div class="cards">${step.hidden
          ? step.cards.map(() => `<div class="card sm back"></div>`).join('')
          : step.cards.map((c) => cardEl(c, { size: 'sm' })).join('')}</div>
        ${step.beat ? '' : '<span class="tagpill">сброс</span>'}
      </div>`);
    });
    out.push(`<div class="tiny muted center" style="margin-top:2px">на столе ${pts(cur.order.filter((o) => !o.hidden).flatMap((o) => o.cards))} очк.</div>`);
  } else if (g.lastTrick) {
    out.push(`<div class="trickempty">Взятку взял <b style="color:#b9f3c9">${esc(seats[g.lastTrick.winner] ? seats[g.lastTrick.winner].name : '')}</b> · ${g.lastTrick.points} очк.${g.lastTrick.closed ? ` (+${g.lastTrick.closed} закрыто)` : ''}</div>`);
  } else if (g.phase === 'dealEnd' || g.phase === 'over') {
    // ничего
  } else if (g.phase === 'combos') {
    out.push(`<div class="trickempty">Раздача. Есть комбинация? Выложи вне очереди 👇</div>`);
  } else {
    out.push(`<div class="trickempty">Стол ждёт первого захода</div>`);
  }
  out.push(`</div>`);
  out.push(`</div>`); // /table

  // статус хода
  if (g.phase === 'play') {
    out.push(`<div class="turnline">
      <span class="dot"></span>
      <span>${isMyTurn ? '<b>Ваш ход</b>' : `Ходит <b>${esc(turnName)}</b>`}${g.current ? ' — бейте или сбрасывайте' : ' — заход'}</span>
      <div class="spacer"></div>
      <span class="tiny muted" id="clock"></span>
    </div>
    <div class="progress"><i id="clockbar" style="width:0%"></i></div>`);
  } else if (g.phase === 'dealEnd' || g.phase === 'over') {
    // ничего
  } else if (g.phase === 'combos') {
    out.push(`<div class="turnline"><span class="dot"></span><span>Окно комбинаций</span><div class="spacer"></div><span class="tiny muted" id="clock"></span></div>
      <div class="progress"><i id="clockbar" style="width:0%"></i></div>`);
  }

  // комбинации
  if (g.phase === 'combos' && g.mySeat >= 0) {
    out.push(`<div class="panel" style="margin-top:8px">
      <h3>Комбинация</h3>
      <div class="row wrap" style="gap:6px">
        ${['bura', 'fourEnds', 'moskva', 'molodka'].map((k) => `<button class="btn sm" data-act="combo" data-kind="${k}">${COMBO_NAME[k]}</button>`).join('')}
        <button class="btn sm primary" data-act="ready">Готов</button>
      </div>
      ${(g.combos || []).filter((c) => c.seat === g.mySeat).length ? `<p class="tiny" style="color:#e8b4ff;margin:8px 0 0">Вы объявили: ${COMBO_NAME[g.combos.find((c) => c.seat === g.mySeat).kind]}</p>` : ''}
      <p class="tiny muted" style="margin:8px 0 0">Лучшая комбинация делает внеочередной заход. Кнопки неактивной комбинации бот отклонит.</p>
    </div>`);
  }

  // рука
  if (g.mySeat >= 0 && g.hands && g.hands[g.mySeat]) {
    const hand = g.hands[g.mySeat];
    const sel = S.selected.filter((id) => hand.includes(id));
    S.selected = sel;
    const need = g.current ? (g.current.need || 1) : 0;
    out.push(`<div class="handarea">
      <div class="hand">
        ${hand.map((id) => cardEl(id, { cls: sel.includes(id) ? 'pick' : '' })).join('')}
      </div>`);
    // действия
    if (isMyTurn) {
      if (!g.current) {
        const others = seats.map((s, i) => (i === mySeat ? null : g.handSizes[i])).filter((x) => x != null && x > 0);
        const maxLead = Math.max(1, Math.min(hand.length, ...(others.length ? others : [hand.length])));
        out.push(`<div class="actions">
          <button class="btn primary" data-act="lead" ${sel.length ? '' : 'disabled'}>
            ${sel.length ? `Заходить ${sel.length} ${plural(sel.length, 'картой', 'картами', 'картами')}` : 'Выберите карты одной масти'}
          </button>
        </div>
        <p class="tiny muted center" style="margin:0">Заходить можно 1–${Math.max(1, maxLead)} картами одной масти</p>`);
      } else {
        out.push(`<div class="actions">
          <button class="btn green" data-act="beat" ${sel.length === need ? '' : 'disabled'}>Побить (${need})</button>
          <button class="btn" data-act="pass" ${sel.length ? '' : 'disabled'}>Сбросить ${sel.length || ''}</button>
        </div>`);
      }
    }
    out.push(`</div>`);
  } else if (g.phase !== 'over') {
    out.push(`<div class="panel small muted center">👀 Вы наблюдаете за столом. Следующая партия — ваша.</div>`);
  }

  // итоги сдачи / финал
  if (g.phase === 'over' && g.final) out.push(finalBlock(g, f));
  else if (g.dealResult && (g.phase === 'dealEnd' || g.phase === 'over')) out.push(resultBlock(g, f));

  // журнал
  if (g.log && g.log.length) {
    out.push(`<div class="panel">
      <h3>За столом</h3>
      <div class="log">${[...g.log].reverse().map((l) => `<div class="${l.kind || ''}">${esc(l.text)}</div>`).join('')}</div>
    </div>`);
  }
  return out.join('');
}

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

function resultBlock(g, f) {
  const r = g.dealResult;
  const seats = g.seats;
  return `<div class="panel">
    <h3>Сдача ${g.deal} сыграна</h3>
    <div class="result">
      ${seats.map((s, i) => `<div class="line ${r.penalties[i] === 0 ? 'zero' : r.penalties[i] === 6 ? 'hot' : ''}">
        ${avatar(s)}
        <div class="nm">${esc(s.name)}${s.isBot ? ' 🐐' : ''}</div>
        <div class="pts">${r.points[i]} очк.${r.hidden && r.hidden[i] ? ` +${r.hidden[i]} закрытых` : ''}</div>
        <div class="pen">+${r.penalties[i]}</div>
      </div>`).join('')}
    </div>
    <div class="row" style="margin-top:10px">
      <div class="small muted grow">Всего: ${seats.map((s, i) => `${esc(s.name)} ${r.totals[i]}`).join(' · ')}</div>
      ${(g.mySeat >= 0 || f.me === g.hostId) ? `<button class="btn primary sm" data-act="next">Следующая сдача</button>` : ''}
    </div>
  </div>`;
}

function finalBlock(g, f) {
  const fin = g.final;
  const seats = g.seats;
  const order = seats.map((s, i) => i).sort((a, b) => fin.scores[a] - fin.scores[b]);
  return `<div class="panel final">
    <h3>Партия окончена</h3>
    <div class="place lose">
      <div style="font-size:22px">💀</div>
      <div>
        <b>${fin.losers.map((i) => esc(seats[i].name)).join(', ')}</b>
        <div class="tiny muted">${fin.scores[fin.losers[0]]} штрафных — проигрыш</div>
      </div>
    </div>
    ${order.filter((i) => !fin.losers.includes(i)).map((i) => `<div class="place">
      ${avatar(seats[i])}
      <div>
        <b>${esc(seats[i].name)}</b>
        <div class="tiny muted">${fin.scores[i]} штрафных</div>
      </div>
      <div class="share">${fin.split[i]}% банка</div>
    </div>`).join('')}
    <p class="tiny muted">Чем меньше штрафных — тем больше доля банка.</p>
    <div class="row" style="margin-top:6px">
      <button class="btn primary grow" data-act="newTable">Новая партия</button>
    </div>
  </div>`;
}

function botPanel(f) {
  const b = f.bot;
  if (!b) return '';
  return `<div class="panel">
    <div class="botcard">
      <div class="botface">${b.emoji}</div>
      <div class="botmeta">
        <div class="row" style="gap:6px"><b>${esc(b.name)}</b> <span class="tagpill">${b.emoji} ${esc(b.level)}</span></div>
        <div class="hint">${esc(b.hint)}</div>
        <div class="progress" style="margin-top:6px"><i style="width:${(b.progress * 100).toFixed(1)}%"></i></div>
        <div class="tiny muted" style="margin-top:3px">${b.xp} XP${b.next ? ` · до «${esc(b.next.name)}» ${b.next.xp - b.xp} XP` : ' · максимум'} · сдач: ${b.deals} · побед: ${b.wins}</div>
      </div>
    </div>
    <div class="brainbars">
      ${Object.entries(b.brain).map(([k, v]) => `<div class="brainbar">${brainLabel(k)}<div class="track"><i style="width:${(v * 100).toFixed(0)}%"></i></div></div>`).join('')}
    </div>
    ${b.streak >= 2 ? `<div class="tiny" style="color:#8fd2ff;margin-top:6px">🔥 серия из ${b.streak} сдач без штрафа</div>` : ''}
    <div class="row" style="margin-top:10px">
      <button class="btn sm grow" data-act="botSheet">Надрочить 🧠</button>
    </div>
  </div>`;
}

function brainLabel(k) {
  return {
    greed: 'жадность',
    trumpSave: 'бережёт козыри',
    leadWidth: 'широкий заход',
    dumpSafe: 'осторожный сброс',
    comboEager: 'любит комбинации',
  }[k] || k;
}

// ── шиты ────────────────────────────────────────────────────
function sheet(f) {
  const kind = S.sheet;
  let content = '';
  if (kind === 'rules') content = rulesSheet();
  if (kind === 'admin') content = adminSheet(f);
  if (kind === 'bot') content = botSheet(f);
  if (kind === 'start') content = startSheet(f);
  if (kind === 'invite') content = inviteSheet(f);
  return `<div class="overlay" data-act="closeSheet"><div class="sheet" onclick="event.stopPropagation()">${content}</div></div>`;
}

function rulesSheet() {
  return `<h2>📖 Правила</h2>
  <div class="rules">
    <p>Колода 36 листов, по 4 карты на игрока, вскрывается козырь. За столом 2–3 человека и бот ${esc(localStorage.getItem('bz_bot') || 'Бруня')} 🐐.</p>
    <h4>Старшинство</h4>
    <table>
      <tr><th>Карта</th><th>Сила</th><th>Очки</th></tr>
      <tr><td>Туз</td><td>старшая</td><td>11</td></tr>
      <tr><td>10</td><td>2-я (выше К, Д, В)</td><td>10</td></tr>
      <tr><td>Король</td><td>3-я</td><td>4</td></tr>
      <tr><td>Дама</td><td>4-я</td><td>3</td></tr>
      <tr><td>Валет</td><td>5-я</td><td>2</td></tr>
      <tr><td>9, 8, 7, 6</td><td>младшие</td><td>0</td></tr>
    </table>
    <h4>Как ходить</h4>
    <ul>
      <li>Заходишь 1–4 картами <b>одной масти</b>.</li>
      <li>Каждый по очереди кладёт столько же карт: бьёт или сбрасывает.</li>
      <li>Козырь бьёт любую некозырную; козырь против козыря — по старшинству.</li>
      <li>Побил последним — взятка твоя. Никто не побил — забирает заходивший.</li>
      <li>Взявший взятку первым добирает и первым ходит.</li>
    </ul>
    <h4>Комбинации (вне очереди)</h4>
    <ul>
      <li><b>Бура</b> — 4 козыря.</li>
      <li><b>4 конца</b> — 4 туза или 4 десятки.</li>
      <li><b>Москва</b> — 3 туза, один из них козырный.</li>
      <li><b>Молодка</b> — 4 карты одной масти.</li>
    </ul>
    <p class="tiny muted">Лучшая комбинация делает внеочередной заход. Если комбинация ушла в игру — она считается как обычный заход.</p>
    <h4>Счёт</h4>
    <table>
      <tr><td>Больше всех очков на взятках</td><td><b>0</b></td></tr>
      <tr><td>Больше 31 очка</td><td><b>2</b></td></tr>
      <tr><td>От 0 до 31</td><td><b>4</b></td></tr>
      <tr><td>Ни одного очка</td><td><b>6</b></td></tr>
    </table>
    <p>Партия до 12 штрафных. Кто набрал 12+ — проиграл. Банк делится: меньше штрафа → больше доля.</p>
    <h4>Бот и его надрочка</h4>
    <p>После каждой сдачи бот получает опыт и раз в 4 сдачи «тренируется»: прогоняет самосплэй, пробует новую черту характера и закрепляет её, если стало лучше. Чем больше играете — тем сильнее ${esc(localStorage.getItem('bz_bot') || 'Бруня')}.</p>
  </div>
  <button class="btn wide" style="margin-top:14px" data-act="closeSheet">Закрыть</button>`;
}

function adminSheet(f) {
  return `<h2>★ Админка</h2>
  <div class="row" style="gap:8px;margin-bottom:10px">
    <input id="addId" type="text" inputmode="numeric" placeholder="Telegram ID" class="grow" style="padding:10px 12px;border-radius:10px;background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.1);color:inherit">
    <button class="btn primary sm" data-act="adminAdd">Добавить</button>
  </div>
  <h4 style="color:var(--muted);font-size:12px;letter-spacing:.1em;text-transform:uppercase;margin:8px 0 6px">Разрешённые ID (${(f.allowed || []).length})</h4>
  <div style="max-height:220px;overflow:auto">
    ${(f.allowed || []).map((id) => `<div class="row" style="padding:6px 2px;border-bottom:1px solid rgba(255,255,255,.06)">
      <span class="mono small">${esc(id)}</span>
      ${(f.players.find((p) => p.id === id) || {}).name ? `<span class="tagpill">${esc(f.players.find((p) => p.id === id).name)}</span>` : ''}
      <div class="spacer"></div>
      <button class="btn sm danger" data-act="adminDel" data-id="${esc(id)}">✕</button>
    </div>`).join('') || '<p class="small muted">Список пуст — клуб открыт для всех… но мы вас пустим только по ID.</p>'}
  </div>
  <h4 style="color:var(--muted);font-size:12px;letter-spacing:.1em;text-transform:uppercase;margin:14px 0 6px">Бот</h4>
  <div class="field">
    <input id="botName" type="text" maxlength="16" value="${esc(f.bot.name)}">
    <button class="btn sm" data-act="renameBot">Имя</button>
  </div>
  <div class="row wrap" style="gap:6px">
    <button class="btn sm danger" data-act="resetBot">Обнулить бота</button>
    <button class="btn sm danger" data-act="resetClub">Сбросить клуб</button>
  </div>
  <p class="tiny muted" style="margin-top:10px">ID можно добавить и удалить на лету — деплой не нужен. Одноразовые ссылки для новичков: кнопка «Позвать» в лобби, ссылка сработает один раз.</p>
  <button class="btn wide" style="margin-top:12px" data-act="closeSheet">Закрыть</button>`;
}

function botSheet(f) {
  const b = f.bot;
  const mem = (b.memory || []).filter((m) => m.deals >= 2).slice(0, 6);
  const learned = b.learned || [];
  return `<h2>🧠 Надрочка ${esc(b.name)}</h2>
  <div class="botcard" style="margin-bottom:12px">
    <div class="botface">${b.emoji}</div>
    <div class="botmeta">
      <div class="lvl">${esc(b.level)}</div>
      <div class="hint">${esc(b.hint)}</div>
      <div class="progress" style="margin-top:6px"><i style="width:${(b.progress * 100).toFixed(1)}%"></i></div>
      <div class="tiny muted" style="margin-top:4px">${b.xp} XP · сдач ${b.deals} · лучший штраф ${b.wins} раз по 0</div>
    </div>
  </div>
  <h4>Характер</h4>
  ${Object.entries(b.brain).map(([k, v]) => `<div style="margin-bottom:8px">
    <div class="row tiny"><span class="muted">${brainLabel(k)}</span><div class="spacer"></div><span class="mono">${(v * 100).toFixed(0)}%</span></div>
    <div class="progress"><i style="width:${(v * 100).toFixed(0)}%"></i></div>
  </div>`).join('')}
  <h4>Журнал обучения</h4>
  ${learned.length ? learned.map((e) => `<div class="row small" style="padding:5px 0;border-bottom:1px solid rgba(255,255,255,.06)">
     <span style="width:20px">${e.accepted ? '✅' : '↩️'}</span>
     <span class="grow">${brainLabel(e.key)} ${e.sign > 0 ? '↑' : '↓'}</span>
     <span class="tiny muted mono">${(e.before || 0).toFixed(2)} → ${(e.after || 0).toFixed(2)}</span>
   </div>`).join('') : '<p class="small muted">Пока пусто. Сыграйте пару сдач.</p>'}
  ${mem.length ? `<h4>Привычки соперников</h4>` + mem.map((m) => `<div class="row small" style="padding:5px 0;border-bottom:1px solid rgba(255,255,255,.06)">
    <span class="grow">${esc(m.name)}</span>
    <span class="tiny muted">сдач ${m.deals} · средн. ${(m.points / m.deals).toFixed(1)} очк.</span>
  </div>`).join('') : ''}
  <button class="btn wide" style="margin-top:14px" data-act="closeSheet">Закрыть</button>`;
}

function startSheet(f) {
  const others = f.players.filter((p) => p.id !== S.me);
  S.startSel = S.startSel && S.startSel.length ? S.startSel.filter((id) => f.players.some((p) => p.id === id)) : [];
  return `<h2>Накрыть стол</h2>
  <p class="small muted" style="margin-top:-4px">Выберите 1–2 друзей. Третьим сядет ${esc(f.bot.name)} 🐐.</p>
  <h4>Игроки</h4>
  <div class="seatopt sel"><div class="check">✓</div>${avatar({ name: myName(), photo: myPhoto() })}<div><b>${esc(myName())}</b><div class="tiny muted">вы · ${esc(S.me)}</div></div></div>
  ${others.length ? others.map((p) => {
    const sel = (S.startSel || []).includes(p.id);
    return `<div class="seatopt ${sel ? 'sel' : ''}" data-act="toggleSeat" data-id="${esc(p.id)}">
      <div class="check">${sel ? '✓' : ''}</div>${avatar(p)}
      <div><b>${esc(p.name)}</b><div class="tiny muted">${esc(p.id)} · ${p.online ? 'в клубе' : 'не открывал'}</div></div>
    </div>`;
  }).join('') : `<p class="small muted">В клубе пока только вы. Позовите друга кнопкой «Позвать».</p>`}
  <h4>Стол</h4>
  <div class="switch"><span>4 конца (4 туза / 4 десятки)</span><div class="sw ${f.options.fourEnds ? 'on' : ''}" data-act="opt" data-opt="fourEnds"></div></div>
  <div class="switch"><span>Скидывать рубашкой вниз</span><div class="sw ${f.options.closedDump ? 'on' : ''}" data-act="opt" data-opt="closedDump"></div></div>
  <div class="row" style="margin-top:14px">
    <button class="btn ghost" data-act="closeSheet">Отмена</button>
    <button class="btn primary grow" data-act="startGame">Раздать</button>
  </div>`;
}

function inviteSheet(f) {
  const base = tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param ? null : null;
  const url = `${location.origin}/app?inv=${encodeURIComponent(S.me)}`;
  return `<h2>Позвать за стол</h2>
  <p class="small muted">Отправьте ссылку другу в Telegram. Одноразовая — впустит одного человека один раз.</p>
  <div class="field"><input id="invUrl" type="text" readonly value="${esc(url)}"><button class="btn primary sm" data-act="copyInv">Копировать</button></div>
  <button class="btn wide" style="margin-top:8px" data-act="shareInv">Поделиться в Telegram</button>
  <p class="tiny muted" style="margin-top:10px">Ссылка одноразовая: второй человек по ней уже не войдёт.</p>
  <button class="btn wide ghost" style="margin-top:10px" data-act="closeSheet">Закрыть</button>`;
}

// ── отрисовка карт (фон) ────────────────────────────────────
function paintCards() {
  document.querySelectorAll('.card[data-card]').forEach((el) => {
    const id = el.dataset.card;
    const c = parseCard(id);
    el.style.backgroundImage = `url('/cards/${FILE[c.s]}_${c.label}.svg')`;
  });
}

// ── клики ───────────────────────────────────────────────────
function bind() {
  document.querySelectorAll('[data-act]').forEach((el) => {
    el.onclick = (ev) => {
      ev.stopPropagation();
      const act = el.dataset.act;
      onAction(act, el, ev);
    };
  });
  document.querySelectorAll('.card[data-card]').forEach((el) => {
    el.onclick = (ev) => {
      ev.stopPropagation();
      if (el.closest('.trick') || el.closest('.scorebar')) return;
      toggleCard(el.dataset.card);
    };
  });
}

function toggleCard(id) {
  const f = S.frame;
  const g = f && f.game;
  if (!g || g.mySeat < 0 || g.phase !== 'play' || g.turn !== g.mySeat) return;
  const hand = g.hands[g.mySeat];
  if (!hand.includes(id)) return;
  const i = S.selected.indexOf(id);
  if (i >= 0) S.selected.splice(i, 1);
  else {
    // заход — только одной масти
    if (!g.current && S.selected.length) {
      const first = parseCard(S.selected[0]);
      const c = parseCard(id);
      if (first.s !== c.s) S.selected = [];
    }
    const need = g.current ? g.current.need : Infinity;
    if (S.selected.length >= need) S.selected.shift();
    S.selected.push(id);
  }
  render();
}

async function onAction(act, el, ev) {
  const f = S.frame;
  const g = f && f.game;
  switch (act) {
    case 'refresh': return api('state');
    case 'rules': S.sheet = 'rules'; return render();
    case 'admin': S.sheet = 'admin'; return render();
    case 'botSheet': S.sheet = 'bot'; return render();
    case 'openBot': S.sheet = 'bot'; return render();
    case 'startSheet':
      if (g) return toast('Сначала доиграйте партию');
      S.sheet = 'start';
      return render();
    case 'invite': S.sheet = 'invite'; return render();
    case 'closeSheet': S.sheet = null; S.selected = []; return render();
    case 'toggleSeat': {
      const id = el.dataset.id;
      S.startSel = S.startSel || [];
      const i = S.startSel.indexOf(id);
      if (i >= 0) S.startSel.splice(i, 1);
      else {
        if (S.startSel.length >= 2) return toast('Максимум два друга');
        S.startSel.push(id);
      }
      return render();
    }
    case 'opt': {
      const key = el.dataset.opt;
      const cur = !!f.options[key];
      const r = await api('options', { [key]: !cur });
      return r;
    }
    case 'startGame': {
      const seats = [{ id: S.me }, ...(S.startSel || []).map((id) => ({ id }))];
      if (seats.length < 2) return toast('Нужен хотя бы один друг за столом');
      S.sheet = null;
      S.selected = [];
      return api('start', { seats });
    }
    case 'newTable':
      S.sheet = 'start';
      return render();
    case 'lead': {
      if (!g) return;
      S.busy = true;
      const r = await api('lead', { cards: S.selected });
      S.busy = false;
      if (r.ok) S.selected = [];
      return r;
    }
    case 'beat': {
      if (!g) return;
      const r = await api('respond', { cards: S.selected, mode: 'beat' });
      if (r.ok) S.selected = [];
      return r;
    }
    case 'pass': {
      if (!g) return;
      const r = await api('respond', { cards: S.selected, mode: 'pass' });
      if (r.ok) S.selected = [];
      return r;
    }
    case 'combo': {
      const r = await api('combo', { kind: el.dataset.kind });
      return r;
    }
    case 'ready': return api('ready');
    case 'next': return api('next');
    case 'adminAdd': {
      const v = (document.getElementById('addId') || {}).value;
      if (!v) return toast('Введите ID');
      const r = await api('admin', { cmd: 'add', id: v.trim() });
      return r;
    }
    case 'adminDel': return api('admin', { cmd: 'remove', id: el.dataset.id });
    case 'renameBot': {
      const v = (document.getElementById('botName') || {}).value;
      if (!v) return;
      return api('admin', { cmd: 'renameBot', name: v });
    }
    case 'resetBot': {
      if (!confirm('Обнулить надрочку бота?')) return;
      return api('admin', { cmd: 'resetBot' });
    }
    case 'resetClub': {
      if (!confirm('Сбросить всех игроков и партию?')) return;
      return api('admin', { cmd: 'reset' });
    }
    case 'copyInv': {
      const v = (document.getElementById('invUrl') || {}).value || '';
      try { await navigator.clipboard.writeText(v); toast('Скопировано'); }
      catch { toast(v); }
      return;
    }
    case 'shareInv': {
      const url = `${location.origin}/app?inv=${encodeURIComponent(S.me)}`;
      const text = `Сыграем в буркозла? 🃏🐐`;
      if (tg && tg.openTelegramLink) {
        tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
      } else {
        window.open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
      }
      return;
    }
    default: return;
  }
}
window.__openAdmin = () => { S.sheet = 'admin'; render(); };

// ── таймер ──────────────────────────────────────────────────
function tickProgress() {
  const el = document.getElementById('clock');
  const bar = document.getElementById('clockbar');
  if (!el) return;
  const f = S.frame;
  const g = f && f.game;
  if (!g) return;
  const now = Date.now();
  const dl = g.phase === 'combos' ? g.comboDeadline : g.moveDeadline;
  const total = g.phase === 'combos' ? 8000 : (g.turn === g.botSeat ? 1200 : 25000);
  if (!dl) { el.textContent = ''; bar.style.width = '0%'; return; }
  const left = Math.max(0, dl - now);
  el.textContent = left > 0 ? `${(left / 1000).toFixed(0)} с` : '';
  bar.style.width = `${Math.min(100, (1 - left / total) * 100).toFixed(1)}%`;
}
setInterval(tickProgress, 200);

// ── старт ───────────────────────────────────────────────────
async function boot() {
  tgInit();
  S.me = myId();
  const q = new URLSearchParams(location.search);
  const inv = q.get('inv');
  const botName = localStorage.getItem('bz_bot');

  await api('hello', { name: myName(), photo: myPhoto() });
  if (S.frame && S.frame.denied) {
    // попробуем одноразовую ссылку
    if (inv) {
      const r = await api('claim', { link: inv });
      if (r.ok) {
        await api('hello', { name: myName(), photo: myPhoto() });
      }
    }
  }
  connect();
  // периодическое обновление на случай потери SSE
  const pull = async () => {
    try {
      const r = await fetch(`/api/frame?uid=${encodeURIComponent(S.me)}`);
      const j = await r.json();
      if (j.frame && j.frame.v >= S.ver) applyFrame(j.frame);
      if (j.frame && j.frame.denied) showGate(j.frame.denied);
    } catch {}
  };
  setInterval(() => { if (!document.hidden) pull(); }, 4000);
  document.addEventListener && document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
  window.addEventListener && window.addEventListener('focus', pull);
  // сброс выбора при смене хода
  setInterval(() => {
    const g = S.frame && S.frame.game;
    if (!g) return;
    if (S.selected.length) {
      const hand = g.hands && g.mySeat >= 0 ? g.hands[g.mySeat] : [];
      if (S.selected.some((id) => !hand.includes(id))) {
        S.selected = S.selected.filter((id) => hand.includes(id));
        render();
      }
    }
  }, 1000);
}

boot();
