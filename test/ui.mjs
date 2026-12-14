// Проверяем, что статистика обучения скрыта, а обычный журнал игры остаётся.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8')
  .replace(/\nboot\(\);\s*$/, '\n');
let html = '';
let renders = 0;
const root = { get innerHTML() { return html; }, set innerHTML(value) { html = value; renders++; } };
const context = vm.createContext({
  window: {},
  document: { getElementById: id => id === 'app' ? root : null, querySelectorAll: () => [] },
  localStorage: { getItem: () => null, setItem: () => {} },
  setInterval: () => 0,
  URLSearchParams,
  console,
});
vm.runInContext(source, context);
vm.runInContext(`
  S.me = '1';
  S.frame = { allowedCount: 3, bot: { name: 'Бруня', xp: 123, level: 'Гранд' }, players: [], game: null };
  render();
`, context);
assert.match(root.innerHTML, /Бруня/);
assert.match(root.innerHTML, /Накрыть стол/);
assert.doesNotMatch(root.innerHTML, /Надрочить|XP|Гранд|жадность|brainbar/i);
const startHtml = vm.runInContext('startSheet({...S.frame, options: {}})', context);
assert.match(startHtml, /бот · всегда за столом/);
assert.match(startHtml, /Можно начать вдвоём с ботом/);
assert.match(startHtml, /Раздать/);
const prior = root.innerHTML;
const rendersBeforePolling = renders;
vm.runInContext('applyFrame({...S.frame, serverTime: 42})', context);
assert.equal(root.innerHTML, prior);
assert.equal(renders, rendersBeforePolling); // таймер сервера сам по себе не перерисовывает окно

const tableHtml = vm.runInContext(`table({
  seats: [{ name: 'Бруня', isBot: true }], score: [0], mySeat: -1,
  trump: 'H', deckLeft: 10, deal: 1, phase: 'dealEnd',
  log: [
    { kind: 'brain', text: 'ОБУЧЕНИЕ СКРЫТО' },
    { kind: 'bot', text: 'XP СКРЫТО' },
    { kind: 'lead', text: 'ИГРОВОЙ ХОД' }
  ]
}, {})`, context);
assert.match(tableHtml, /ИГРОВОЙ ХОД/);
assert.doesNotMatch(tableHtml, /ОБУЧЕНИЕ СКРЫТО|XP СКРЫТО/);
assert.doesNotMatch(vm.runInContext('rulesSheet()', context), /надроч|самосплэй/i);
console.log('Проверки интерфейса пройдены');
