// ─────────────────────────────────────────────────────────────
//  Карты: 36 листов, масти, старшинство и очки
//  Порядок старшинства в буркозле: A > 10 > K > Q > J > 9 > 8 > 7 > 6
//  Очки: A=11, 10=10, K=4, Q=3, J=2, 9..6=0
// ─────────────────────────────────────────────────────────────

export const SUITS = ['S', 'H', 'D', 'C']; // пики, червы, бубны, трефы
export const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAME = { S: 'пики', H: 'червы', D: 'бубны', C: 'трефы' };
export const SUIT_COLOR = { S: 'black', C: 'black', H: 'red', D: 'red' };

// ранги в числовом виде: 6..14, где 11=J, 12=Q, 13=K, 14=A, 10=10
export const RANKS = [6, 7, 8, 9, 10, 11, 12, 13, 14];
export const RANK_LABEL = {
  6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};

// сила карты внутри масти (не совпадает с числовым рангом!)
export const ORDER = {
  6: 1, 7: 2, 8: 3, 9: 4, 11: 5, 12: 6, 13: 7, 10: 8, 14: 9,
};

export const POINTS = {
  14: 11, 10: 10, 13: 4, 12: 3, 11: 2,
};

export function cardPoints(card) {
  return POINTS[card.r] || 0;
}

export function cardStrength(card) {
  return ORDER[card.r] || 0;
}

export function cardId(card) {
  return card.s + RANK_LABEL[card.r];
}


const LABEL_TO_RANK = Object.fromEntries(
  Object.entries(RANK_LABEL).map(([r, label]) => [label, Number(r)])
);

export function cardFromId(id) {
  if (!id || typeof id !== 'string') return { s: 'S' };
  const s = id[0];
  const label = id.slice(1);
  return { s, r: LABEL_TO_RANK[label] };
  // (undefined для несуществующей карты)
}

export function cardName(card) {
  return RANK_LABEL[card.r] + SUIT_SYMBOL[card.s];
}

export function cardsNames(cards) {
  return cards.map(cardName).join(' ');
}

export function sortHand(hand) {
  return [...hand].sort(
    (a, b) => SUITS.indexOf(a.s) - SUITS.indexOf(b.s) || cardStrength(b) - cardStrength(a)
  );
}

export function makeDeck() {
  const deck = [];
  for (const s of SUITS) for (const r of RANKS) deck.push({ s, r });
  return deck;
}

export function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Бьёт ли карта a карту b при козыре trump.
 * Козырь бьёт некозырь; козырь против козыря — по старшинству;
 * в одной масти — по старшинству; чужая масть не бьёт.
 */
export function beats(a, b, trump) {
  const aT = a.s === trump;
  const bT = b.s === trump;
  if (aT && !bT) return true;
  if (!aT && bT) return false;
  if (a.s !== b.s) return false;
  return cardStrength(a) > cardStrength(b);
}

/** Бьёт ли набор карт (по позициям) текущие карты */
export function beatsAll(newCards, oldCards, trump) {
  if (newCards.length !== oldCards.length) return false;
  for (let i = 0; i < newCards.length; i++) {
    if (!beats(newCards[i], oldCards[i], trump)) return false;
  }
  return true;
}

export function sumPoints(cards) {
  return cards.reduce((n, c) => n + cardPoints(c), 0);
}

/** Самые дешёвые (по очкам и силе) карты для сброса/автохода */
export function cheapest(cards, count, trump) {
  return [...cards]
    .sort((a, b) => {
      const ap = cardPoints(a) * 10 + cardStrength(a) + (a.s === trump ? -1 : 0);
      const bp = cardPoints(b) * 10 + cardStrength(b) + (b.s === trump ? -1 : 0);
      return ap - bp;
    })
    .slice(0, count);
}
