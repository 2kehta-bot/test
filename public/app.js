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
  auth: null,
  frame: null,
  selected: [],
  busy: false,
  es: null,
  ver: 0,
  sheet: null,
  trickFlash: null,
  startMode: 'bot',
  startWithBot: true,
  startOptions: null,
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
    headers: { 'content-type': 'application/json', authorization: `Bearer ${S.auth}` },
    body: JSON.stringify({ uid: S.me, ...body }),
  });
  let j;
  try { j = await r.json(); } catch { j = { ok: false, error: 'Сеть' }; }
  if (j.frame) applyFrame(j.frame);
  if (r.status === 401) {
    if (S.es) S.es.abort();
    S.auth = null;
    showGate(j.error || 'Откройте игру заново через Telegram.');
  } else if (!j.ok && j.error) toast(j.error);
  if (j.denied) showGate(j.denied);
  return j;
}

function applyFrame(f) {
  if (!f) return;
  // serverTime меняется на каждом опросе, даже если стол не изменился.
  const comparable = ({ serverTime, ...rest }) => JSON.stringify(rest);
  const unchanged = S.frame && comparable(S.frame) === comparable(f);
  if (S.sheet === 'start' && f.game && !f.game.gameOver && (!S.frame?.game || S.frame.game.gameOver)) {
    S.sheet = null;
    S.selected = [];
  }
  S.frame = f;
  if (f.v) S.ver = f.v;
  if (f.bot && f.bot.name) localStorage.setItem('bz_bot', f.bot.name);
  if (!unchanged) render();
}

// ── SSE ─────────────────────────────────────────────────────
function connect() {
  if (S.es) S.es.abort();
  if (!S.auth) return;
  const controller = new AbortController();
  S.es = controller;
  (async () => {
    try {
      const response = await fetch('/api/stream', {
        headers: { authorization: `Bearer ${S.auth}` }, signal: controller.signal,
      });
      if (!response.ok) {
        let result = {};
        try { result = await response.json(); } catch {}
        if (response.status === 401 || response.status === 403) {
          S.auth = null;
          showGate(result.denied || result.error || 'Доступ закрыт.');
          return;
        }
        throw new Error('Ошибка потока');
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let end;
        while ((end = buffer.indexOf('\n\n')) !== -1) {
          const event = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = event.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
          if (!data) continue;
          let d;
          try { d = JSON.parse(data); } catch { continue; }
          if ((d.init || d.ping) && d.frame) applyFrame(d.frame);
          else if (d.state === 'changed' && d.v !== S.ver) {
            fetch('/api/frame', { headers: { authorization: `Bearer ${S.auth}` } })
              .then(r => r.json())
              .then(x => { if (x.frame) applyFrame(x.frame); else if (x.denied || x.error) showGate(x.denied || x.error); })
              .catch(() => {});
          }
        }
      }
    } catch (e) {
      if (controller.signal.aborted) return;
    }
    if (!controller.signal.aborted && S.auth) setTimeout(connect, 2500);
  })();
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
    ${S.me ? `<p class="tiny muted">Ваш ID: <code>${esc(S.me)}</code></p>` : ''}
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
  const oldSheet = root.querySelector?.('.sheet');
  const sameSheet = oldSheet && oldSheet.dataset.kind === S.sheet;
  const scrollTop = sameSheet ? oldSheet.scrollTop : 0;
  const active = sameSheet && oldSheet.contains(document.activeElement) ? document.activeElement : null;
  const activeId = active?.id;
  const selection = activeId && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
  const values = sameSheet ? Array.from(oldSheet.querySelectorAll('input[id]'), el => [el.id, el.value]) : [];
  const g = f.game;
  const parts = [];
  parts.push(topbar(f));
  if (!g) {
    parts.push(lobby(f));
  } else {
    parts.push(table(g, f));
  }
  if (S.sheet) parts.push(sheet(f));
  root.innerHTML = parts.join('');
  if (sameSheet) {
    const newSheet = root.querySelector('.sheet');
    if (newSheet) {
      newSheet.scrollTop = scrollTop;
      for (const [id, value] of values) {
        const input = document.getElementById(id);
        if (input && !input.readOnly) input.value = value;
      }
      const input = activeId && document.getElementById(activeId);
      if (input) {
        input.focus({ preventScroll: true });
        if (selection && input.setSelectionRange) input.setSelectionRange(...selection);
      }
    }
  }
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
    <p class="small muted" style="margin-top:-2px">Играйте с <b style="color:#b9f3c9">${esc(f.bot.name)}</b> 🐐 или со всеми друзьями онлайн — с ботом или без.</p>
    <h4 class="tiny muted" style="letter-spacing:.1em;text-transform:uppercase;margin:14px 0 6px">Кто в клубе</h4>
    <div class="row wrap" style="gap:6px">
      ${[S.me, ...others.map((o) => o.id)].map((id) => {
        const p = id === S.me ? { id: S.me, name: myName(), photo: myPhoto() } : others.find((o) => o.id === id) || { id, name: id };
        return `<span class="tagpill" style="padding:5px 9px;font-size:12px">${avatar(p)} ${esc(p.name)}${id === S.me ? ' (вы)' : p.online ? ' · онлайн' : ' · не в сети'}</span>`;
      }).join('')}
    </div>
    <div class="row" style="margin-top:16px">
      <button class="btn primary grow" data-act="startSheet">Накрыть стол</button>
      <button class="btn ghost" data-act="invite">Позвать</button>
    </div>
    <p class="tiny muted" style="margin:10px 0 0">Для игры с друзьями каждый должен открыть клуб в Telegram.</p>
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
  const gameLog = (g.log || []).filter((entry) => entry.kind !== 'brain' && entry.kind !== 'bot');
  if (gameLog.length) {
    out.push(`<div class="panel">
      <h3>За столом</h3>
      <div class="log">${[...gameLog].reverse().map((l) => `<div class="${l.kind || ''}">${esc(l.text)}</div>`).join('')}</div>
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

// ── шиты ────────────────────────────────────────────────────
function sheet(f) {
  const kind = S.sheet;
  let content = '';
  if (kind === 'rules') content = rulesSheet();
  if (kind === 'admin') content = adminSheet(f);
  if (kind === 'start') content = startSheet(f);
  if (kind === 'invite') content = inviteSheet(f);
  return `<div class="overlay" data-act="closeSheet"><div class="sheet" data-kind="${esc(kind)}" onclick="event.stopPropagation()">${content}</div></div>`;
}

function rulesSheet() {
  return `<h2>📖 Правила</h2>
  <div class="rules">
    <p>Колода 36 листов, по 4 карты на игрока, вскрывается козырь. За столом 2–4 игрока: люди и, по желанию, бот ${esc(localStorage.getItem('bz_bot') || 'Бруня')} 🐐.</p>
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
    </div>`).join('') || '<p class="small muted">Список пуст — вход закрыт.</p>'}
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
  <p class="tiny muted" style="margin-top:10px">ID можно добавить и удалить на лету — деплой не нужен. Доступ есть только у людей из списка.</p>
  <button class="btn wide" style="margin-top:12px" data-act="closeSheet">Закрыть</button>`;
}

function startSheet(f) {
  const others = f.players.filter((p) => p.id !== S.me && p.online);
  const withFriends = S.startMode === 'online';
  const opts = S.startOptions || f.options;
  const count = 1 + (withFriends ? others.length : 0) + (withFriends ? Number(S.startWithBot) : 1);
  return `<h2>Новая партия</h2>
  <p class="small muted">Выберите, с кем играть. Счёт новой партии начнётся с нуля.</p>
  <div class="row wrap" style="gap:8px;margin:12px 0">
    <button class="btn ${!withFriends ? 'primary' : ''} grow" data-act="modeBot" aria-pressed="${!withFriends}">С Бруней</button>
    <button class="btn ${withFriends ? 'primary' : ''} grow" data-act="modeOnline" aria-pressed="${withFriends}">Все онлайн</button>
  </div>
  <h4>За столом</h4>
  <div class="seatopt sel"><div class="check">✓</div>${avatar({ name: myName(), photo: myPhoto() })}<div><b>${esc(myName())}</b><div class="tiny muted">вы</div></div></div>
  ${withFriends ? others.map((p) => `<div class="seatopt sel"><div class="check">✓</div>${avatar(p)}<div><b>${esc(p.name)}</b><div class="tiny muted">онлайн</div></div></div>`).join('') : ''}
  <div class="seatopt ${!withFriends || S.startWithBot ? 'sel' : ''}" ${withFriends ? 'data-act="toggleBot" role="button"' : ''}>
    <div class="check">${!withFriends || S.startWithBot ? '✓' : ''}</div><div class="avatar">🐐</div><div><b>${esc(f.bot.name)}</b><div class="tiny muted">${withFriends ? 'нажмите, чтобы добавить или убрать' : 'бот'}</div></div>
  </div>
  ${withFriends && !others.length ? '<p class="small muted">Пока никого нет онлайн. Попросите друзей открыть игру в Telegram.</p>' : ''}
  <p class="tiny muted">Игроков: ${count}. ${count < 2 ? 'Нужны хотя бы двое: включите бота или позовите друга.' : count > 4 ? 'Максимум четыре участника за столом.' : withFriends ? 'В этот стол попадут все, кто онлайн в момент раздачи.' : 'Вы и Бруня сыграете вдвоём.'}</p>
  <h4>Настройки</h4>
  <div class="switch"><span>4 конца (4 туза / 4 десятки)</span><div class="sw ${opts.fourEnds ? 'on' : ''}" data-act="opt" data-opt="fourEnds"></div></div>
  <div class="switch"><span>Скидывать рубашкой вниз</span><div class="sw ${opts.closedDump ? 'on' : ''}" data-act="opt" data-opt="closedDump"></div></div>
  <div class="row" style="margin-top:14px">
    <button class="btn ghost" data-act="closeSheet">Отмена</button>
    <button class="btn primary grow" data-act="startGame" ${count < 2 || count > 4 || S.busy ? 'disabled' : ''}>Раздать</button>
  </div>`;
}

function inviteSheet(f) {
  const url = 'https://t.me/Brunkozel_bot?startapp';
  return `<h2>Позвать за стол</h2>
  <p class="small muted">Отправьте ссылку другу в Telegram. Войти смогут только люди из списка доступа.</p>
  <div class="field"><input id="invUrl" type="text" readonly value="${esc(url)}"><button class="btn primary sm" data-act="copyInv">Копировать</button></div>
  <button class="btn wide" style="margin-top:8px" data-act="shareInv">Поделиться в Telegram</button>
  <p class="tiny muted" style="margin-top:10px">Если друга нет в списке, администратор должен добавить его ID.</p>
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
    case 'startSheet':
      if (g) return toast('Сначала доиграйте партию');
      S.startMode = 'bot'; S.startWithBot = true; S.startOptions = { ...f.options };
      S.sheet = 'start';
      return render();
    case 'invite': S.sheet = 'invite'; return render();
    case 'closeSheet': S.sheet = null; S.selected = []; return render();
    case 'modeBot': S.startMode = 'bot'; return render();
    case 'modeOnline': S.startMode = 'online'; return render();
    case 'toggleBot': S.startWithBot = !S.startWithBot; return render();
    case 'opt': {
      const key = el.dataset.opt;
      if (!['fourEnds', 'closedDump'].includes(key)) return;
      S.startOptions = { ...(S.startOptions || f.options), [key]: !(S.startOptions || f.options)[key] };
      return render();
    }
    case 'startGame': {
      if (S.busy) return;
      S.busy = true;
      try {
        const r = await api('start', { mode: S.startMode, withBot: S.startWithBot, ...(S.startOptions || f.options) });
        if (r.ok) { S.sheet = null; S.selected = []; render(); }
        return r;
      } finally { S.busy = false; }
    }
    case 'newTable':
      S.startMode = 'bot'; S.startWithBot = true; S.startOptions = { ...f.options };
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
      if (!confirm('Обнулить обучение бота?')) return;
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
      const url = 'https://t.me/Brunkozel_bot?startapp';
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
  if (!tg || !tg.initData) {
    showGate('Откройте игру через кнопку бота в Telegram. Вход по введённому ID отключён.');
    return;
  }
  let auth;
  try {
    const response = await fetch('/api/auth', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ initData: tg.initData }),
    });
    auth = await response.json();
  } catch {
    showGate('Не удалось подключиться. Попробуйте открыть игру снова.');
    return;
  }
  if (!auth.ok || !auth.uid || !auth.session) {
    showGate(auth.error || 'Не удалось подтвердить аккаунт Telegram.');
    return;
  }
  S.me = String(auth.uid);
  S.auth = auth.session;

  const hello = await api('hello', { name: myName(), photo: myPhoto() });
  if (hello.denied) {
    // Недопущенный аккаунт не может обращаться к состоянию клуба.
    return;
  }
  if (!hello.ok) return;
  connect();
  // периодическое обновление на случай потери SSE
  const pull = async () => {
    try {
      if (!S.auth) return;
      const r = await fetch('/api/frame', { headers: { authorization: `Bearer ${S.auth}` } });
      const j = await r.json();
      if (j.frame && j.frame.v >= S.ver) applyFrame(j.frame);
      if (j.denied || j.error) showGate(j.denied || j.error);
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
