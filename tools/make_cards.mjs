// Генератор дефолтных карт: 36 SVG + рубашка. Без внешних ассетов.
// Запуск: node tools/make_cards.mjs  → public/cards/*.svg
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.join(process.cwd(), 'public/cards');
fs.mkdirSync(OUT, { recursive: true });

const SUITS = {
  S: { sym: '♠', red: false, name: 'spades' },
  H: { sym: '♥', red: true, name: 'hearts' },
  D: { sym: '♦', red: true, name: 'diamonds' },
  C: { sym: '♣', red: false, name: 'clubs' },
};
const LABELS = ['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

// расположение «глазков»: [x, y, поворот]
function pips(rank) {
  const L = 33, R = 67;
  const rows = (ys) => ys.flatMap((y) => [[L, y, 0], [R, y, 180]]);
  switch (rank) {
    case '6': return rows([30, 62, 94]);
    case '7': return [...rows([28, 58, 88]), [50, 73, 0]];
    case '8': return [...rows([26, 56, 86, 116]).slice(0, 0), [L, 28, 0], [R, 28, 180], [L, 60, 0], [R, 60, 180], [L, 92, 0], [R, 92, 180], [L, 116, 0], [R, 116, 180]];
    case '9': return [...rows([24, 52, 80, 108]), [50, 66, 0]];
    case '10': return [...rows([22, 46, 72, 96]), [50, 34, 0], [50, 104, 180]];
    default: return [];
  }
}

function pipMarkup(rank) {
  if (rank === 'A') return '';
  if (rank === 'J' || rank === 'Q' || rank === 'K') return face(rank);
  const list = pips(rank);
  const size = rank === '10' ? 14 : 16;
  return list
    .map(([x, y, rot]) =>
      `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle" dominant-baseline="middle" font-family="Georgia,'Times New Roman',serif" transform="rotate(${rot} ${x} ${y})" class="sym">${SUIT_PLACEHOLDER}</text>`)
    .join('');
}

let SUIT_PLACEHOLDER = '§';

function face(rank) {
  // рамка + крупная литера + символ масти: читаемо в миниатюре
  return `
  <g class="face">
    <rect x="20" y="22" width="60" height="96" rx="8" fill="none" stroke-width="1.4" opacity=".55"/>
    <rect x="24" y="62" width="52" height="18" rx="4" opacity=".12"/>
    <text x="50" y="60" font-size="34" text-anchor="middle" font-family="Georgia,'Times New Roman',serif" font-weight="700" class="sym">${rank}</text>
    <text x="50" y="106" font-size="16" text-anchor="middle" class="sym">§</text>
  </g>`;
}

function cardSvg(rank, suitKey) {
  const suit = SUITS[suitKey];
  const color = suit.red ? '#c0392b' : '#1e2a33';
  let body = pipMarkup(rank).replaceAll('§', suit.sym);
  if (rank === 'A') {
    body = `<text x="50" y="88" font-size="62" text-anchor="middle" class="sym">${suit.sym}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140" width="200" height="280">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2=".3" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset=".75" stop-color="#fbf7ef"/>
      <stop offset="1" stop-color="#efe7d8"/>
    </linearGradient>
  </defs>
  <rect x="1.5" y="1.5" width="97" height="137" rx="8.5" fill="url(#paper)" stroke="#cdc2ae" stroke-width="1"/>
  <rect x="4.5" y="4.5" width="91" height="131" rx="6.5" fill="none" stroke="${color}" stroke-opacity=".14"/>
  <g fill="${color}" stroke="none">${body}</g>
  <g fill="${color}">
    <text x="13" y="20" font-size="14" font-weight="700" text-anchor="middle" font-family="Georgia,'Times New Roman',serif">${rank}</text>
    <text x="13" y="31" font-size="11" text-anchor="middle">${suit.sym}</text>
  </g>
  <g fill="${color}" transform="rotate(180 100 140)">
    <text x="13" y="20" font-size="14" font-weight="700" text-anchor="middle" font-family="Georgia,'Times New Roman',serif">${rank}</text>
    <text x="13" y="31" font-size="11" text-anchor="middle">${suit.sym}</text>
  </g>
</svg>`;
}

function backSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140" width="200" height="280">
  <defs>
    <pattern id="pat" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="14" height="14" fill="#14342f"/>
      <path d="M0 0h7v7H0z" fill="#1b453d"/>
      <circle cx="10.5" cy="10.5" r="1.5" fill="#c9a24a" opacity=".55"/>
    </pattern>
    <linearGradient id="gloss" x1="0" y1="0" x2=".2" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity=".14"/>
      <stop offset=".45" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity=".3"/>
    </linearGradient>
  </defs>
  <rect x="1.5" y="1.5" width="97" height="137" rx="8.5" fill="url(#pat)" stroke="#c9a24a" stroke-opacity=".65"/>
  <rect x="1.5" y="1.5" width="97" height="137" rx="8.5" fill="url(#gloss)"/>
  <rect x="7" y="7" width="86" height="126" rx="5.5" fill="none" stroke="#c9a24a" stroke-opacity=".4"/>
  <g transform="translate(50 70)" opacity=".9">
    <ellipse cx="0" cy="0" rx="19" ry="19" fill="#0f2a25" stroke="#c9a24a" stroke-opacity=".8"/>
    <text x="0" y="7" font-size="18" text-anchor="middle" fill="#c9a24a" font-family="Georgia,serif">Б</text>
  </g>
</svg>`;
}

let n = 0;
for (const label of LABELS) {
  for (const [sk, su] of Object.entries(SUITS)) {
    fs.writeFileSync(path.join(OUT, `${su.name}_${label}.svg`), cardSvg(label, sk));
    n++;
  }
}
fs.writeFileSync(path.join(OUT, 'back.svg'), backSvg());
console.log(`Готово: ${n} карт + рубашка → ${OUT}`);
