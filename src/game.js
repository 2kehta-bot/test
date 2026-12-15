// ─────────────────────────────────────────────────────────────
//  Движок «Буркозла» — чистые функции, без Cloudflare.
//  Гоняется в Node в тестах и внутри Durable Object.
// ─────────────────────────────────────────────────────────────

import {
  makeDeck, shuffle, sortHand, beatsAll, cardPoints, cardStrength,
  cardId, cardsNames, SUIT_SYMBOL, SUIT_NAME, cardFromId, RANKS,
} from './cards.js';

export const SCORE_LIMIT = 12;
export const HAND_SIZE = 4;
export const POINTS_IN_DECK = 120;

export const COMBO = {
  BURA: 'bura',
  FOUR_ENDS: 'fourEnds',
  MOSKVA: 'moskva',
  MOLODKA: 'molodka',
};

export const COMBO_INFO = {
  bura: { name: 'Бура', priority: 4, desc: '4 козыря' },
  fourEnds: { name: '4 конца', priority: 3, desc: '4 туза или 4 десятки' },
  moskva: { name: 'Москва', priority: 2, desc: '3 туза, один — козырный' },
  molodka: { name: 'Молодка', priority: 1, desc: '4 карты одной масти' },
};

export const BOT_NAME = 'Бруня';

export function seatNext(g, seat) {
  return (seat + 1) % g.n;
}

export function handPoints(cards) {
  return cards.reduce((n, c) => n + cardPoints(c), 0);
}

/** Все комбинации в руке */
export function findCombos(hand, trump, options = {}) {
  const out = [];
  if (options.combosEnabled === false) return out;
  const trumps = hand.filter((c) => c.s === trump);
  const acs = hand.filter((c) => c.r === 14);
  const tens = hand.filter((c) => c.r === 10);

  if (trumps.length >= 4) out.push({ kind: COMBO.BURA, cards: trumps.slice(0, 4).map(cardId) });
  if (options.fourEnds !== false) {
    if (acs.length === 4) out.push({ kind: COMBO.FOUR_ENDS, cards: acs.map(cardId) });
    else if (tens.length === 4) out.push({ kind: COMBO.FOUR_ENDS, cards: tens.map(cardId) });
  }
  if (acs.length >= 3 && acs.some((c) => c.s === trump)) {
    const ta = acs.find((c) => c.s === trump);
    const rest = acs.filter((c) => c !== ta).slice(0, 2);
    out.push({ kind: COMBO.MOSKVA, cards: [ta, ...rest].map(cardId) });
  }
  for (const s of ['S', 'H', 'D', 'C']) {
    if (s === trump) continue;
    const same = hand.filter((c) => c.s === s);
    if (same.length >= 4) out.push({ kind: COMBO.MOLODKA, cards: same.slice(0, 4).map(cardId) });
  }
  return out;
}

function log(g, text, kind = 'info') {
  g.log.push({ t: Date.now(), text, kind });
  if (g.log.length > 140) g.log.splice(0, g.log.length - 140);
}

export function cardsFromHand(hand, ids) {
  const out = [];
  const pool = [...hand];
  for (const id of ids) {
    const card = cardFromId(id);
    const idx = pool.findIndex((c) => c.s === card.s && c.r === card.r);
    if (idx < 0) return null;
    out.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return out;
}

export function removeCards(hand, cards) {
  for (const c of cards) {
    const idx = hand.findIndex((h) => h.s === c.s && h.r === c.r);
    if (idx >= 0) hand.splice(idx, 1);
  }
}

// ── Создание партии ─────────────────────────────────────────

export function createGame(seats, options = {}, rng = Math.random) {
  const n = seats.length;
  const g = {
    n,
    seats: seats.map((s, i) => ({ id: s.id, name: s.name, isBot: !!s.isBot, seat: i })),
    options: {
      fourEnds: options.fourEnds !== false,
      closedDump: !!options.closedDump,
      combosEnabled: options.combosEnabled !== false,
    },
    score: new Array(n).fill(0),
    deal: 0,
    dealer: Math.floor(rng() * n),
    starter: 0,
    phase: 'dealing',
    log: [],
    history: [],
    dealResult: null,
    gameOver: false,
    final: null,
    lastTrick: null,
    comboEndsAt: 0,
  };
  startDeal(g, rng);
  return g;
}

export function startDeal(g, rng = Math.random) {
  const n = g.n;
  g.deal += 1;
  const deck = shuffle(makeDeck(), rng);
  const hands = Array.from({ length: n }, () => []);
  let idx = 0;
  for (let round = 0; round < HAND_SIZE; round++) {
    for (let i = 0; i < n; i++) hands[i].push(deck[idx++]);
  }
  g.trumpCard = deck[idx++];
  g.deck = deck.slice(idx); // по правилам вскрытая карта остаётся в колоде последней
  g.trump = g.trumpCard.s;
  g.hands = hands.map(sortHand);
  g.taken = Array.from({ length: n }, () => []);
  g.hidden = new Array(n).fill(0);
  g.current = null;
  g.lastTrick = null;
  g.trickNo = 0;
  g.dealResult = null;
  g.phase = 'combos';
  g.combos = [];
  g.comboReady = new Array(n).fill(false);
  g.comboEndsAt = Date.now() + 10000;
  // Каждой сдаче нужны новые таймеры, а не истёкшие от предыдущей.
  g.comboDeadline = 0;
  g.moveDeadline = 0;
  g.moveDeadlineFor = null;
  // сдающий ротируется каждую сдачу
  g.starter = (g.dealer + 1) % n;
  g.turn = g.starter;
  log(
    g,
    `Сдача ${g.deal}. Козырь ${SUIT_SYMBOL[g.trump]} (${SUIT_NAME[g.trump]}). Первым ходит ${g.seats[g.turn].name}.`,
    'deal'
  );
  return g;
}

// ── Вспомогательные ─────────────────────────────────────────

export function activeSeats(g) {
  return g.seats.map((_, i) => i).filter((i) => g.hands[i].length > 0);
}

export function currentBase(g) {
  if (!g.current) return null;
  return g.current.best ? g.current.best.cards : g.current.lead.cards;
}

export function maxLead(g, seat) {
  // нельзя заходить картами больше, чем есть у любого из соперников с картами
  const others = g.seats
    .map((_, i) => i)
    .filter((i) => i !== seat && g.hands[i].length > 0)
    .map((i) => g.hands[i].length);
  const own = g.hands[seat].length;
  return Math.max(0, Math.min(own, ...(others.length ? others : [own])));
}

export function canLead(g, seat, ids) {
  if (g.phase !== 'play' || g.current || g.turn !== seat) return false;
  const hand = g.hands[seat];
  if (!Array.isArray(ids) || ids.length === 0) return false;
  if (ids.length > maxLead(g, seat)) return false;
  const cards = cardsFromHand(hand, ids);
  if (!cards || cards.length !== ids.length) return false;
  return cards.every((c) => c.s === cards[0].s);
}

export function leadOptions(g, seat) {
  const hand = g.hands[seat];
  const max = maxLead(g, seat);
  const bySuit = {};
  for (const c of hand) (bySuit[c.s] ||= []).push(c);
  const out = [];
  for (const s of Object.keys(bySuit)) {
    const inSuit = bySuit[s];
    for (let k = 1; k <= Math.min(max, inSuit.length); k++) {
      // все варианты по k карт одной масти (обычно их немного)
      const combos = choose(inSuit, k);
      for (const combo of combos) out.push(combo.map(cardId));
    }
  }
  return out;
}

function choose(arr, k) {
  const out = [];
  const rec = (start, cur) => {
    if (cur.length === k) return out.push([...cur]);
    for (let i = start; i < arr.length; i++) {
      cur.push(arr[i]);
      rec(i + 1, cur);
      cur.pop();
    }
  };
  rec(0, []);
  return out;
}

// ── Ход ─────────────────────────────────────────────────────

export function lead(g, seat, ids) {
  if (!canLead(g, seat, ids)) return { error: 'Так заходить нельзя' };
  const cards = cardsFromHand(g.hands[seat], ids);
  removeCards(g.hands[seat], cards);
  // в розыгрыше участвуют все, у кого остались карты, и сам заходивший
  g.current = {
    lead: { seat, cards },
    best: null,
    order: [{ seat, cards, beat: true, lead: true }],
    actors: g.seats.map((_, i) => i).filter((i) => i === seat || g.hands[i].length > 0),
    need: cards.length,
  };
  g.trickNo += 1;
  log(g, `${g.seats[seat].name} заходит: ${cardsNames(cards)}.`, 'lead');
  const nxt = nextActor(g, seat);
  if (nxt === null) return { ...resolveTrick(g), trickDone: true };
  g.turn = nxt;
  return { ok: true };
}

function nextActor(g, from) {
  const acted = new Set(g.current.order.map((o) => o.seat));
  for (let k = 1; k <= g.n; k++) {
    const s = (from + k) % g.n;
    if (g.current.actors.includes(s) && !acted.has(s)) return s;
  }
  return null;
}

export function mustPlayCount(g, seat) {
  if (!g.current) return 1;
  return Math.min(g.current.need, g.hands[seat].length);
}

export function beatOptions(g, seat) {
  const hand = g.hands[seat] || [];
  if (!g.current) return [];
  const base = currentBase(g);
  if (!base || hand.length < base.length) return [];
  const bySuit = {};
  for (const c of hand) (bySuit[c.s] ||= []).push(c);
  const groups = [...Object.values(bySuit)];
  const out = [];
  const rec = (idx, cur) => {
    if (idx === base.length) {
      if (beatsAll(cur, base, g.trump)) out.push(cur.map(cardId));
      return;
    }
    for (const grp of groups) {
      for (const c of grp) {
        if (cur.some((x) => x.s === c.s && x.r === c.r)) continue;
        cur.push(c);
        rec(idx + 1, cur);
        cur.pop();
      }
    }
  };
  // дедупликация по старту, чтобы не взрывать перебор
  const seen = new Set();
  const rec2 = (idx, cur) => {
    if (out.length > 40) return;
    if (idx === base.length) {
      if (beatsAll(cur, base, g.trump)) {
        const key = cur.map(cardId).sort().join(',');
        if (!seen.has(key)) {
          seen.add(key);
          out.push(cur.map(cardId));
        }
      }
      return;
    }
    for (const grp of groups) {
      for (const c of grp) {
        if (cur.some((x) => x.s === c.s && x.r === c.r)) continue;
        cur.push(c);
        rec2(idx + 1, cur);
        cur.pop();
      }
    }
  };
  rec2(0, []);
  return out;
}

export function respond(g, seat, ids, mode = 'pass') {
  if (g.phase !== 'play' || !g.current) return { error: 'Нечего бить' };
  if (g.turn !== seat) return { error: 'Не ваш ход' };
  const hand = g.hands[seat];
  const need = g.current.need;
  const cards = cardsFromHand(hand, ids);
  if (!cards || cards.length === 0) return { error: 'Карты не выбраны' };
  if (cards.length > need) return { error: `Можно положить не больше ${need}` };
  const allIn = cards.length === hand.length;
  if (cards.length < need && !allIn) return { error: `Нужно положить ${need} карт` };
  const base = currentBase(g);
  const canBeat = cards.length === base.length && beatsAll(cards, base, g.trump);

  if (mode === 'beat') {
    if (!canBeat) return { error: mode === 'beat' && cards.length < base.length ? 'Недостаточно карт' : 'Эти карты не бьют' };
    removeCards(hand, cards);
    g.current.best = { seat, cards };
    g.current.order.push({ seat, cards, beat: true });
    log(g, `${g.seats[seat].name} бьёт: ${cardsNames(cards)}.`, 'beat');
  } else {
    removeCards(hand, cards);
    const hidden = !!g.options.closedDump;
    g.current.order.push({ seat, cards, beat: false, hidden });
    log(
      g,
      hidden
        ? `${g.seats[seat].name} сбрасывает ${cards.length} карт(ы) рубашкой вниз.`
        : `${g.seats[seat].name} сбрасывает: ${cardsNames(cards)}.`,
      'pass'
    );
  }
  const nxt = nextActor(g, seat);
  if (nxt === null) return { ...resolveTrick(g), trickDone: true };
  g.turn = nxt;
  return { ok: true };
}

export function resolveTrick(g) {
  const cur = g.current;
  if (!cur) return { ok: true };
  const winner = cur.best ? cur.best.seat : cur.lead.seat;
  let pts = 0;
  let hiddenCount = 0;
  for (const step of cur.order) {
    if (step.hidden) {
      hiddenCount += step.cards.length;
      g.hidden[winner] += step.cards.length;
    } else {
      pts += handPoints(step.cards);
      g.taken[winner].push(...step.cards);
    }
  }
  g.lastTrick = {
    winner,
    points: pts,
    closed: hiddenCount,
    cards: cur.order.map((s) => ({
      seat: s.seat, cards: s.cards.map(cardId), beat: s.beat, hidden: !!s.hidden,
    })),
  };
  log(
    g,
    `Взятка → ${g.seats[winner].name}: ${pts} очк.${hiddenCount ? ` (+${hiddenCount} закрыто)` : ''}`,
    'trick'
  );
  g.taken[winner].push(...cur.order.filter((s) => s.hidden).flatMap((s) => s.cards));
  g.current = null;
  drawToHands(g, winner);
  g.starter = winner;

  if (g.hands.every((h) => h.length === 0)) return { ...finishDeal(g), dealDone: true };

  if (g.hands[winner].length > 0) {
    g.turn = winner;
  } else {
    for (let k = 1; k <= g.n; k++) {
      const s = (winner + k) % g.n;
      if (g.hands[s].length > 0) {
        g.turn = s;
        break;
      }
    }
  }
  return { ok: true, winner, points: pts };
}

export function drawToHands(g, winner) {
  const n = g.n;
  let drew = true;
  while (drew) {
    drew = false;
    for (let k = 0; k < n; k++) {
      const seat = (winner + k) % n;
      if (g.hands[seat].length >= HAND_SIZE) continue;
      const card = drawCard(g);
      if (!card) return;
      g.hands[seat].push(card);
      drew = true;
    }
  }
  g.hands = g.hands.map(sortHand);
}

export function drawCard(g) {
  if (g.deck.length > 0) return g.deck.pop();
  if (g.trumpCard) {
    const c = g.trumpCard;
    g.trumpCard = null;
    return c;
  }
  return null;
}

export function finishDeal(g) {
  const n = g.n;
  const points = g.taken.map((cards) => handPoints(cards));
  const max = Math.max(...points);
  const penalties = points.map((p) => {
    if (p === 0) return 6;
    if (p === max) return 0;
    if (p > 31) return 2;
    return 4;
  });
  g.score = g.score.map((s, i) => s + penalties[i]);
  g.dealResult = {
    points,
    penalties,
    hidden: [...g.hidden],
    max,
    totals: [...g.score],
  };
  g.history.push({ deal: g.deal, points, penalties });
  g.phase = 'dealEnd';
  g.gameOver = g.score.some((s) => s >= SCORE_LIMIT);
  if (g.gameOver) {
    g.phase = 'over';
    g.final = finalStanding(g.score);
    log(g, `Партия окончена. Проиграл: ${g.final.losers.map((i) => g.seats[i].name).join(', ')}.`, 'over');
  } else {
    const zeros = penalties.map((p, i) => (p === 0 ? i : -1)).filter((i) => i >= 0);
    g.dealer = zeros.length ? zeros[0] : (g.starter ?? 0);
    log(
      g,
      `Итог сдачи: ${g.seats.map((s, i) => `${s.name} ${points[i]} очк.`).join(' · ')}`,
      'score'
    );
  }
  return { ok: true, dealDone: true, penalties };
}

export function finalStanding(scores) {
  const n = scores.length;
  let losers = scores.map((s, i) => (s >= SCORE_LIMIT ? i : -1)).filter((i) => i >= 0);
  let winners = scores.map((s, i) => (s < SCORE_LIMIT ? i : -1)).filter((i) => i >= 0);
  if (winners.length === 0) {
    const worst = scores.indexOf(Math.max(...scores));
    losers = [worst];
    winners = scores.map((_, i) => i).filter((i) => i !== worst);
  }
  let split = new Array(n).fill(0);
  if (n === 2) {
    const win = scores[0] <= scores[1] ? 0 : 1;
    split = scores.map((_, i) => (i === win ? 100 : 0));
    losers = [1 - win];
    winners = [win];
  } else if (winners.length === 1) {
    split[winners[0]] = 100;
  } else {
    const weights = winners.map((i) => Math.max(6 - scores[i], 1));
    const total = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    winners.forEach((i, k) => {
      const v = Math.floor((weights[k] / total) * 100);
      split[i] = v;
      acc += v;
    });
    let rest = 100 - acc;
    const order = winners.map((i, k) => ({ i, w: weights[k] })).sort((a, b) => b.w - a.w);
    let k = 0;
    while (rest > 0) {
      split[order[k % order.length].i] += 1;
      k += 1;
      rest -= 1;
    }
  }
  return {
    scores: [...scores],
    losers,
    winners,
    best: scores.indexOf(Math.min(...scores)),
    split,
  };
}

export function nextDeal(g, rng = Math.random) {
  if (g.gameOver) return { error: 'Партия окончена' };
  startDeal(g, rng);
  return { ok: true };
}

// ── Комбинации ─────────────────────────────────────────────

export function playerCombos(g, seat) {
  return findCombos(g.hands[seat] || [], g.trump, g.options);
}

export function declareCombo(g, seat, kind) {
  if (g.phase !== 'combos') return { error: 'Окно комбинаций закрыто' };
  if (!g.seats[seat]) return { error: 'Нет такого игрока' };
  if (g.combos.some((c) => c.seat === seat)) return { error: 'Вы уже объявили комбинацию' };
  const found = playerCombos(g, seat).find((c) => c.kind === kind);
  if (!found) return { error: 'Такой комбинации нет' };
  g.combos.push({ seat, kind, cards: found.cards, priority: COMBO_INFO[kind].priority });
  log(g, `${g.seats[seat].name}: «${COMBO_INFO[kind].name}»!`, 'combo');
  return { ok: true };
}

export function resolveCombos(g) {
  if (g.phase !== 'combos') return { ok: true };
  g.phase = 'play';
  if (g.combos.length) {
    const sorted = [...g.combos].sort(
      (a, b) => b.priority - a.priority || dist(g, a.seat) - dist(g, b.seat)
    );
    const best = sorted[0];
    const cards = best.cards.map(cardFromId);
    removeCards(g.hands[best.seat], cards);
    g.current = {
      lead: { seat: best.seat, cards },
      best: null,
      order: [{ seat: best.seat, cards, beat: true, lead: true }],
      actors: g.seats.map((_, i) => i).filter((i) => i === best.seat || g.hands[i].length > 0),
      need: cards.length,
    };
    g.trickNo += 1;
    log(g, `${g.seats[best.seat].name} выкладывает «${COMBO_INFO[best.kind].name}» вне очереди: ${cardsNames(cards)}.`, 'combo');
    const nxt = nextActor(g, best.seat);
    if (nxt === null) {
      const r = resolveTrick(g);
      return { ok: true, comboSeat: best.seat, kind: best.kind, ...r };
    }
    g.turn = nxt;
    return { ok: true, comboSeat: best.seat, kind: best.kind };
  }
  g.turn = g.starter;
  return { ok: true };
}

function dist(g, seat) {
  return (seat - g.starter + g.n) % g.n;
}

// ── Проекция для клиента ───────────────────────────────────

export function publicGame(g, viewerSeat) {
  if (!g) return null;
  const full = viewerSeat === undefined || viewerSeat === null;
  const showHands = g.gameOver || g.phase === 'over';
  return {
    n: g.n,
    deal: g.deal,
    trump: g.trump,
    trumpCard: g.trumpCard ? cardId(g.trumpCard) : null,
    deckLeft: g.deck.length,
    hands: g.hands.map((h, i) => (full || showHands || i === viewerSeat ? h.map(cardId) : null)),
    handSizes: g.hands.map((h) => h.length),
    taken: g.taken.map((cards) => ({
      count: cards.length,
      points: handPoints(cards),
    })),
    takenCards: g.taken.map((cards) => (full || showHands ? cards.map(cardId) : null)),
    hidden: g.hidden,
    phase: g.phase,
    turn: g.turn,
    starter: g.starter,
    dealer: g.dealer,
    current: g.current
      ? {
          lead: { seat: g.current.lead.seat, cards: g.current.lead.cards.map(cardId) },
          best: g.current.best ? { seat: g.current.best.seat, cards: g.current.best.cards.map(cardId) } : null,
          need: g.current.need,
          order: g.current.order.map((s) => ({
            seat: s.seat, cards: s.hidden && !showHands && !full ? s.cards.map(() => null) : s.cards.map(cardId), beat: s.beat, hidden: !!s.hidden,
          })),
        }
      : null,
    lastTrick: g.lastTrick ? {
      ...g.lastTrick,
      cards: g.lastTrick.cards.map((step) => ({ ...step, cards: step.hidden && !showHands && !full ? step.cards.map(() => null) : step.cards })),
    } : null,
    combos: (g.combos || []).map((c) => ({ seat: c.seat, kind: c.kind, cards: c.cards })),
    comboReady: (g.comboReady || []).slice(),
    comboEndsAt: g.comboEndsAt,
    combosEnabled: g.options.combosEnabled,
    score: g.score,
    dealResult: g.dealResult,
    gameOver: g.gameOver,
    final: g.final,
    trickNo: g.trickNo,
    log: g.log.slice(-30),
  };
}
