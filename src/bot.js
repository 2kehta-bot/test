// ─────────────────────────────────────────────────────────────
//  Бот «Бруня».
//
//  Главное про счёт: 0 штрафных получает тот, кто взял БОЛЬШЕ ВСЕХ
//  очков на взятках. Поэтому задача бота — собрать больше очков, чем
//  соперники, но при этом не остаться с нулём (за ноль — 6).
//
//  «Надрочка»: (1+1)-эволюционная стратегия по окну из нескольких
//  сдач + память о привычках конкретных игроков. Параметры характера
//  и опыт живут в Durable Object и не сбрасываются между партиями.
// ─────────────────────────────────────────────────────────────

import { cardPoints, cardStrength, cardId, ORDER } from './cards.js';
import {
  leadOptions, beatOptions, currentBase, playerCombos, declareCombo, handPoints, maxLead,
} from './game.js';

export const DEFAULT_BRAIN = {
  greed: 0.55,      // насколько охотно лезет за жирной взяткой
  trumpSave: 0.45,  // бережёт ли козыри до последнего
  leadWidth: 0.4,   // склонность заходить 2-4 картами
  dumpSafe: 0.6,    // сбрасывает только мусор, рискуя упустить взятку
  comboEager: 0.7,  // выкладывает комбинации
};

export const BRAIN_LABELS = {
  greed: 'жадность',
  trumpSave: 'бережёт козыри',
  leadWidth: 'широкий заход',
  dumpSafe: 'осторожный сброс',
  comboEager: 'любит комбинации',
};

export const LEVELS = [
  { xp: 0, name: 'Новичок', emoji: '🍼', hint: 'ещё путается в мастях' },
  { xp: 12, name: 'Подмастерье', emoji: '🔧', hint: 'уже не сбрасывает тузов' },
  { xp: 40, name: 'Шнырь', emoji: '🃏', hint: 'держит козыри на потом' },
  { xp: 90, name: 'Буркозёл', emoji: '🐐', hint: 'считает очки на столе' },
  { xp: 180, name: 'Мастер', emoji: '🎩', hint: 'видит связки в руках' },
  { xp: 320, name: 'Гранд', emoji: '👑', hint: 'надрочен до предела' },
];

export function levelFor(xp) {
  let cur = LEVELS[0];
  let next = null;
  for (const l of LEVELS) {
    if (xp >= l.xp) {
      cur = l;
      next = LEVELS[LEVELS.indexOf(l) + 1] || null;
    }
  }
  const span = next ? Math.max(1, next.xp - cur.xp) : 1;
  const into = next ? xp - cur.xp : 1;
  return { ...cur, next, progress: next ? Math.max(0, Math.min(1, into / span)) : 1 };
}

export function newBotState(name = 'Бруня') {
  return {
    name,
    brain: { ...DEFAULT_BRAIN },
    xp: 0,
    deals: 0,
    wins: 0,
    zeros: 0,
    best: 0,
    worst: 999,
    streak: 0,
    history: [],
    learned: [],
    // память об игроках: id -> привычки
    memory: {},
    train: null,       // текущий опыт: {from, key, window:[], base}
    avgWindow: [],     // последние штрафы (для оценки)
    bestAvg: 6,
    note: '',
  };
}

const clamp = (x) => Math.max(0.05, Math.min(0.95, x));

// ── Заход ───────────────────────────────────────────────────

function chooseLead(g, seat, hand, brain, rng) {
  const trump = g.trump;
  const max = Math.min(maxLead(g, seat), hand.length);
  const bySuit = {};
  for (const c of hand) (bySuit[c.s] ||= []).push(c);
  const myPts = handPoints(g.taken[seat]);
  const oppPts = g.seats.map((_, i) => i).filter((i) => i !== seat).map((i) => handPoints(g.taken[i]));
  const maxOpp = oppPts.length ? Math.max(...oppPts) : 0;
  const behind = Math.max(0, maxOpp - myPts);
  const hunting = behind > 0 || myPts === 0;
  const suitCount = Object.keys(bySuit).length;

  const scored = Object.keys(bySuit).map((s) => {
    const cards = [...bySuit[s]].sort((a, b) => cardStrength(b) - cardStrength(a));
    const top = cards[0];
    const avgStrength = cards.reduce((n, c) => n + cardStrength(c), 0) / cards.length;
    const isTrump = s === trump;
    let score = avgStrength;
    if (top.r === 14) score += 5;
    if (top.r === 10) score += 3;
    // бережём козыри: чем выше trumpSave, тем ниже приоритет козырного захода
    if (isTrump) score += 4 - brain.trumpSave * 9;
    // последняя масть на руке — не ходим ею широко без нужды
    if (suitCount === 1) score -= 2;
    // охота за очками — приоритет мастям с тузом/десяткой
    if (hunting && (top.r === 14 || top.r === 10)) score += 2.5;
    return { s, cards, score, isTrump };
  });
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best) return null;

  const wallet = Math.min(max, best.cards.length);
  let count = 1;
  const width = brain.leadWidth * (hunting ? 1 : 0.55);
  if (wallet >= 2 && rng() < width) count = 2;
  if (wallet >= 3 && rng() < width * 0.5) count = 3;
  if (wallet >= 4 && rng() < width * 0.22) count = 4;
  // связка сверху (Т+10+К) — заходим парой: такую почти не бьют
  if (best.cards.length >= 2 && cardStrength(best.cards[0]) >= 8 && cardStrength(best.cards[1]) >= 7) {
    count = Math.max(count, Math.min(2, wallet));
  }
  // козырями широко не заходим
  if (best.isTrump && count > 1) count = 1;
  return { kind: 'lead', ids: best.cards.slice(0, count).map(cardId) };
}

// ── Ответ ───────────────────────────────────────────────────

function chooseResponse(g, seat, hand, brain, rng) {
  const trump = g.trump;
  const base = currentBase(g);
  if (!base) return null;
  const need = Math.min(base.length, hand.length);
  const opts = beatOptions(g, seat);
  const pot = handPoints(g.current.order.filter((o) => !o.hidden).flatMap((o) => o.cards)) +
    handPoints(base);
  const myPts = handPoints(g.taken[seat]);
  const oppPts = g.seats.map((_, i) => i).filter((i) => i !== seat).map((i) => handPoints(g.taken[i]));
  const maxOpp = oppPts.length ? Math.max(...oppPts) : 0;
  const behind = Math.max(0, maxOpp - myPts);
  const lastActor = isLastActor(g, seat);
  const deckLeft = g.deck.length + (g.trumpCard ? 1 : 0);
  const endgame = deckLeft <= 6;

  if (opts.length) {
    const table = opts.map((ids) => {
      const cards = ids.map((id) => hand.find((c) => cardId(c) === id)).filter(Boolean);
      const cost = cards.reduce((n, c) => n + cardPoints(c), 0);
      const trumpsUsed = cards.filter((c) => c.s === trump).length;
      const power = cards.reduce((n, c) => n + cardStrength(c), 0);
      return { ids, cost, trumpsUsed, power };
    });
    table.sort((a, b) => a.trumpsUsed - b.trumpsUsed || a.cost - b.cost || a.power - b.power);
    const pick = table[0];

    // выгода от взятия: очки на столе + догоняем соперника
    let want = pot / 18 + behind / 40 + brain.greed * 0.5;
    if (lastActor) want += 0.35; // последний почти всегда забирает
    else want -= 0.25;          // могут перебить — риск
    // тратим козырь — жалко, если trumpSave высокий
    want -= pick.trumpsUsed * (0.35 + brain.trumpSave * 0.35);
    // уже лидируем и стол пустой — не тратим ресурсы
    if (myPts > maxOpp && pot <= 6) want -= 0.45 * brain.greed;
    // в конце колоды взятки заканчиваются — берём всё, что можно
    if (endgame) want += 0.5;
    // ноль очков — самый плохой исход (6 штрафа): хватаем хоть что-то
    if (myPts === 0 && pot >= 0) want += 0.45;
    if (want > 0) return { kind: 'beat', ids: pick.ids };
    // если бьём бесплатной картой — мелочью, то можно и так
    if (pick.cost === 0 && rng() < 0.4) return { kind: 'beat', ids: pick.ids };
  }

  // Сброс. dumpSafe: выше — сбрасываем совсем мусор, бережём козыри и очки.
  const dumpSafe = brain.dumpSafe;
  const sorted = [...hand].sort((a, b) => {
    const aP = cardPoints(a);
    const bP = cardPoints(b);
    const aT = a.s === trump ? 1 : 0;
    const bT = b.s === trump ? 1 : 0;
    // при осторожном сбросе: нули вперёд, козыри назад
    const aKey = dumpSafe * (aP * 2 + aT * 6) + (1 - dumpSafe) * (cardStrength(a) * -1);
    const bKey = dumpSafe * (bP * 2 + bT * 6) + (1 - dumpSafe) * (cardStrength(b) * -1);
    return aKey - bKey;
  });
  return { kind: 'pass', ids: sorted.slice(0, Math.min(need, sorted.length)).map(cardId) };
}

function isLastActor(g, seat) {
  const cur = g.current;
  if (!cur) return false;
  const acted = new Set(cur.order.map((o) => o.seat));
  acted.add(seat);
  return cur.actors.every((a) => acted.has(a));
}

// ── Точка входа ─────────────────────────────────────────────

export function botMove(g, seat, state, rng = Math.random) {
  const brain = { ...DEFAULT_BRAIN, ...((state && state.brain) || {}) };
  const hand = g.hands[seat];
  if (!hand || !hand.length) return null;
  if (!g.current) return chooseLead(g, seat, hand, brain, rng);
  return chooseResponse(g, seat, hand, brain, rng);
}

export function botCombo(g, seat, state, rng = Math.random) {
  const brain = { ...DEFAULT_BRAIN, ...((state && state.brain) || {}) };
  const combos = playerCombos(g, seat);
  if (!combos.length) return null;
  if (rng() > brain.comboEager) return null;
  const order = ['bura', 'fourEnds', 'moskva', 'molodka'];
  return order.find((k) => combos.some((c) => c.kind === k)) || null;
}

export function botComboPhase(g, seat, state, rng = Math.random) {
  const kind = botCombo(g, seat, state, rng);
  if (kind) return declareCombo(g, seat, kind);
  return null;
}

// ── Обучение ────────────────────────────────────────────────
//
// «Надрочка»: раз в TRAIN_WINDOW сдач бот прогоняет быстрый самосплэй
// против «эталонного» соперника, пробует мутацию одного параметра
// своего характера и оставляет её, только если стало строго лучше.
// Так он реально подбирает стиль игры, а прогресс виден в UI.

import { createGame, lead, respond, resolveCombos } from './game.js';

export const TRAIN_WINDOW = 4;       // сдач между шагами обучения
export const EVAL_DEALS = 36;        // самосплэй-сдач на одну оценку

/** Оценка мозга: сколько в среднем штрафа он ловит в самосплэе.
 *  Соперники — фиксированный «эталон», иначе сравнение бессмысленно. */
export function evaluateBrain(brain, deals = EVAL_DEALS, rng = Math.random) {
  let total = 0;
  const opponent = { brain: REFERENCE_BRAIN };
  for (let d = 0; d < deals; d++) {
    const g = createGame(
      [{ id: 1, name: 'A' }, { id: 2, name: 'B' }, { id: 3, name: 'Me', isBot: true }],
      { fourEnds: rng() < 0.75, closedDump: rng() < 0.4 },
      rng
    );
    const me = 2;
    if (g.phase === 'combos') resolveCombos(g);
    let guard = 0;
    while (g.phase === 'play' && guard++ < 400) {
      const seat = g.turn;
      const st = seat === me ? { brain } : opponent;
      const mv = botMove(g, seat, st, rng);
      if (!mv) break;
      const res = mv.kind === 'lead' ? lead(g, seat, mv.ids) : respond(g, seat, mv.ids, mv.kind);
      if (res.error) break;
    }
    total += (g.dealResult && g.dealResult.penalties[me]) ?? 6;
  }
  return total / deals;
}

export const REFERENCE_BRAIN = { ...DEFAULT_BRAIN };

/**
 * Шаг обучения: перебираем параметры, мутируем лучший, закрепляем при улучшении.
 */
export function trainStep(brain, rng = Math.random) {
  const cur = { ...DEFAULT_BRAIN, ...brain };
  const before = evaluateBrain(cur, EVAL_DEALS, rng);
  const keys = Object.keys(DEFAULT_BRAIN);
  let best = { brain: cur, event: null };
  // за шаг пробуем 2 случайных параметра в обе стороны — недорого и быстрее сходится
  for (let k = 0; k < 2; k++) {
    const key = keys[Math.floor(rng() * keys.length)];
    const sign = rng() < 0.5 ? -1 : 1;
    const trial = { ...best.brain };
    trial[key] = clamp(trial[key] + sign * 0.2);
    const after = evaluateBrain(trial, EVAL_DEALS, rng);
    const accepted = after < before - 0.02;
    if (accepted) best = { brain: trial, event: { key, sign, before, after, accepted } };
    else if (!best.event) best.event = { key, sign, before, after, accepted: false };
  }
  if (best === cur || !best.event) best.event = best.event || { key: '-', sign: 0, before, after: before, accepted: false };
  return { brain: best.brain, event: best.event };
}

export function observeDeal(state, penalty, points, rng = Math.random) {
  const s = {
    ...state,
    brain: { ...DEFAULT_BRAIN, ...(state.brain || {}) },
    memory: { ...(state.memory || {}) },
    history: [...(state.history || []), { deal: (state.deals || 0) + 1, penalty, points }].slice(-80),
    learned: [...(state.learned || [])],
    avgWindow: [...(state.avgWindow || []), penalty].slice(-20),
  };
  s.deals = (s.deals || 0) + 1;
  s.xp = (s.xp || 0) + (penalty === 0 ? 6 : penalty === 2 ? 3 : penalty === 4 ? 1.2 : 0.4);
  if (penalty === 0) { s.wins = (s.wins || 0) + 1; s.streak = (s.streak || 0) + 1; } else s.streak = 0;
  if (points === 0) s.zeros = (s.zeros || 0) + 1;
  s.best = Math.max(s.best || 0, points);
  s.worst = Math.min(s.worst ?? 999, points);

  let event = null;
  let message = '';
  if (s.deals - (s.trainedAt || 0) >= TRAIN_WINDOW) {
    s.trainedAt = s.deals;
    const out = trainStep(s.brain, rng);
    s.brain = out.brain;
    event = out.event;
    if (event && event.accepted) {
      message = `🧠 ${BRAIN_LABELS[event.key]} ${event.sign > 0 ? '↑' : '↓'}: ${event.before.toFixed(2)} → ${event.after.toFixed(2)} — закреплено`;
    } else if (event) {
      message = `🧠 ${BRAIN_LABELS[event.key]} ${event.sign > 0 ? '↑' : '↓'}: не пошло (${event.before.toFixed(2)} → ${event.after.toFixed(2)}), оставил как было`;
    }
    s.learned = [...s.learned, { t: Date.now(), ...event, brain: { ...s.brain } }].slice(-40);
  }
  return { state: s, event, message };
}

export function rememberOpponent(state, oppId, info) {
  const mem = { ...(state.memory || {}) };
  const cur = mem[oppId] || { deals: 0, points: 0, zeros: 0, wins: 0 };
  mem[oppId] = {
    deals: cur.deals + 1,
    points: cur.points + (info.points || 0),
    zeros: cur.zeros + (info.points === 0 ? 1 : 0),
    wins: cur.wins + (info.penalty === 0 ? 1 : 0),
  };
  return { ...state, memory: mem };
}
