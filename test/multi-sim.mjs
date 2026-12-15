// Полные партии с разным числом участников и проверкой всех карт и очков.
import assert from 'node:assert/strict';
import { createGame, resolveCombos, lead, respond, nextDeal } from '../src/game.js';
import { botMove, DEFAULT_BRAIN } from '../src/bot.js';
let seed = 3126;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
for (const n of [2,3,4]) {
  for (let game = 0; game < 30; game++) {
    const g = createGame(Array.from({length:n}, (_,i) => ({id:String(i),name:`Игрок ${i}`})), {closedDump: game % 2 === 0}, rng);
    let deals = 0;
    while (!g.gameOver && deals++ < 50) {
      resolveCombos(g);
      let moves = 0;
      while (g.phase === 'play' && moves++ < 400) {
        const move = botMove(g, g.turn, {brain:DEFAULT_BRAIN}, rng);
        assert.ok(move, 'возможен ход');
        const result = move.kind === 'lead' ? lead(g,g.turn,move.ids) : respond(g,g.turn,move.ids,move.kind);
        assert.ok(!result.error, result.error);
      }
      assert.ok(g.dealResult, 'сдача должна завершиться');
      assert.equal(g.dealResult.points.reduce((a,b)=>a+b, 0),120, 'все очки карт учтены');
      assert.equal(g.taken.reduce((sum,cards)=>sum+cards.length,0),36, 'все карты учтены');
      if (!g.gameOver) nextDeal(g, rng);
    }
    assert.ok(g.gameOver && g.final, 'партия доиграна до финала');
    assert.ok(g.score.some(x => x >= 12));
  }
  console.log(`30 партий на ${n} игроков пройдены`);
}
