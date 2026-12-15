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
assert.match(startHtml, /С Бруней/);
assert.match(startHtml, /Все онлайн/);
assert.match(startHtml, /Вы и Бруня сыграете вдвоём/);
vm.runInContext(`S.startMode = 'online'; S.startWithBot = false; S.frame.players = [
  {id:'2', name:'Друг', online:true}, {id:'3',name:'Не в сети',online:false}
]`, context);
const onlineHtml = vm.runInContext('startSheet({...S.frame, options: {}})', context);
assert.match(onlineHtml, /Друг/);
assert.doesNotMatch(onlineHtml, /Не в сети/);
assert.match(onlineHtml, /data-act="toggleBot"/);
assert.match(onlineHtml, /Игроков: 2/);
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
// Кнопка запуска передаёт режим и настройки, а не список устаревших игроков.
vm.runInContext(`
  S.frame.options = {fourEnds:true, closedDump:false};
  S.startOptions = {fourEnds:false, closedDump:true};
  S.startMode = 'online'; S.startWithBot = false;
  globalThis.testAction = null;
  api = async (action, body) => { globalThis.testAction = {action, body}; return {ok:true}; };
  render = () => {};
`, context);
await vm.runInContext("onAction('startGame', {}, {})", context);
const action = vm.runInContext('testAction', context);
assert.equal(action.action, 'start');
assert.equal(action.body.mode, 'online');
assert.equal(action.body.withBot, false);
assert.equal(action.body.fourEnds, false);
assert.equal(action.body.closedDump, true);
console.log('Проверки интерфейса пройдены');
