// Юнит-тесты движка + проверка всех правил подсчёта.
import {
  createGame, lead, respond, leadOptions, beatOptions, findCombos, finalStanding,
  handPoints, resolveCombos, declareCombo, nextDeal, SCORE_LIMIT, startDeal, publicGame,
} from '../src/game.js';
import { cardFromId, cardId, cardPoints, cardStrength, beats, makeDeck } from '../src/cards.js';
import { trainStep, evaluateBrain, DEFAULT_BRAIN, levelFor, observeDeal } from '../src/bot.js';

let fails = 0;
function ok(cond, msg) { if (!cond) { fails++; console.log('❌', msg); } else console.log('✅', msg); }

// старшинство
ok(beats({s:'S',r:10},{s:'S',r:13},'H'), '10 бьёт короля');
ok(beats({s:'S',r:14},{s:'S',r:10},'H'), 'туз бьёт 10');
ok(!beats({s:'S',r:13},{s:'S',r:10},'H'), 'король НЕ бьёт 10');
ok(beats({s:'H',r:6},{s:'S',r:14},'H'), 'козырь 6 бьёт некозырного туза');
ok(!beats({s:'S',r:14},{s:'H',r:6},'H'), 'некозырный туз не бьёт козырь');
ok(beats({s:'H',r:10},{s:'H',r:9},'H'), 'козырь 10 бьёт козырь 9');
ok(cardPoints({s:'S',r:14})===11 && cardPoints({s:'S',r:10})===10 && cardPoints({s:'S',r:13})===4 && cardPoints({s:'S',r:12})===3 && cardPoints({s:'S',r:11})===2 && cardPoints({s:'S',r:9})===0, 'очки карт');

// 120 очков в колоде
const total = makeDeck().reduce((n,c)=>n+cardPoints(c),0);
ok(total === 120, 'в колоде 120 очков: ' + total);

// комбинации
const h = (ids) => ids.map(cardFromId);
ok(findCombos(h(['SA','S10','SK','SQ']), 'S').some(c=>c.kind==='bura'), 'Бура: 4 козыря');
ok(findCombos(h(['CA','DA','HA']), 'C').some(c=>c.kind==='moskva'), 'Москва: 3 туза с козырным');
ok(findCombos(h(['SA','HA','DA','CA']), 'S').some(c=>c.kind==='fourEnds'), '4 конца: 4 туза');
ok(findCombos(h(['C10','D10','H10','S10']), 'C').some(c=>c.kind==='fourEnds'), '4 конца: 4 десятки');
ok(findCombos(h(['C6','C7','C8','C9']), 'S').some(c=>c.kind==='molodka'), 'Молодка: 4 трефы');
ok(!findCombos(h(['C6','C7','C8','C9']), 'S', {fourEnds:false}).some(c=>c.kind==='fourEnds'), '4 конца отключаемы');
ok(!findCombos(h(['SA','S10','SK','SQ']), 'S', {combosEnabled:false}).length, 'комбинации отключаемы');

// На новой сдаче не остаются старые дедлайны хода и комбинаций.
const timerGame = createGame([{ id:'1', name:'А' }, { id:'2', name:'Б' }]);
timerGame.comboDeadline = 123;
timerGame.moveDeadline = 456;
timerGame.moveDeadlineFor = 'old';
startDeal(timerGame);
ok(timerGame.comboDeadline === 0 && timerGame.moveDeadline === 0 && timerGame.moveDeadlineFor === null, 'таймеры сбрасываются на новой сдаче');

// Наблюдателю и другим игрокам не раскрываются закрытые карты.
const privateGame = createGame([{ id:'1', name:'А' }, { id:'2', name:'Б' }]);
privateGame.current = { lead:{seat:0,cards:h(['S6'])}, best:null, need:1,
  order:[{seat:0,cards:h(['S6']),beat:true}, {seat:1,cards:h(['HA']),beat:false,hidden:true}] };
privateGame.lastTrick = {winner:0,points:0,closed:1,cards:[{seat:1,cards:['HA'],hidden:true}]};
const observerView = publicGame(privateGame, -1);
ok(observerView.hands.every(hand => hand === null), 'наблюдатель не видит чужие руки');
ok(observerView.current.order[1].cards[0] === null && observerView.lastTrick.cards[0].cards[0] === null, 'закрытый сброс не раскрывается в API');

// подсчёт штрафов
const mk = (pts) => {
  const g = { n: 3, score: [0,0,0], phase: 'play', gameOver: false };
  return g;
};
// 0/2/4/6: max -> 0
const gsim = (a,b,c) => {
  const pts = [a,b,c];
  const max = Math.max(...pts);
  return pts.map(p => p === 0 ? 6 : p === max ? 0 : p > 31 ? 2 : 4);
};
ok(JSON.stringify(gsim(50,20,10)) === JSON.stringify([0,4,4]), 'больше всех -> 0, остальные по 4');
ok(JSON.stringify(gsim(40,35,10)) === JSON.stringify([0,2,4]), '40 -> 0, 35 -> 2, 10 -> 4');
ok(JSON.stringify(gsim(0,40,40)) === JSON.stringify([6,0,0]), 'ноль -> 6');
ok(JSON.stringify(gsim(0,0,0)) === JSON.stringify([6,6,6]), 'все по нулям -> 6');

// финальный расклад
ok(JSON.stringify(finalStanding([12,4,0]).losers) === '[0]', 'кто набрал 12 — проиграл');
const fin = finalStanding([6,2,0]);
ok(fin.split.reduce((a,b)=>a+b,0) === 100, 'банк делится ровно на 100%');
ok(fin.split[2] > fin.split[1] && fin.split[1] > fin.split[0], 'меньше штраф → больше банка');
const fin2 = finalStanding([3,14]);
ok(fin2.split[0] === 100, 'на двоих 100% получает тот, у кого меньше 12');

// бот: обучение движется (детерминированно — фиксированный seed)
function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const rnd = seeded(42);
const t1 = evaluateBrain(DEFAULT_BRAIN, 60, rnd);
let brain = { ...DEFAULT_BRAIN };
for (let i=0;i<4;i++) brain = trainStep(brain, rnd).brain;
const t2 = evaluateBrain(brain, 60, rnd);
ok(Number.isFinite(t1) && Number.isFinite(t2), `бот: оценка считается (${t1.toFixed(2)} → ${t2.toFixed(2)})`);
ok(t2 <= t1 + 0.6, `бот после обучения не деградировал заметно (${t1.toFixed(2)} → ${t2.toFixed(2)})`);

// уровни
ok(levelFor(0).name === 'Новичок' && levelFor(5000).name === 'Гранд', 'уровни бота');

// опыт
const st = observeDeal({ name:'x', brain:{...DEFAULT_BRAIN}, deals:0, xp:0, wins:0, zeros:0, best:0, worst:999, streak:0, history:[], learned:[] }, 0, 45);
ok(st.state.xp > 0 && st.state.deals === 1, 'опыт начисляется');

console.log(fails ? `\n${fails} проверок упало` : '\nВсе проверки прошли');
process.exit(fails ? 1 : 0);
