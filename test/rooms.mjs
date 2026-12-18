import assert from 'node:assert/strict';
import { Club } from '../src/club.js';
import { createGame, finishDeal, resolveCombos } from '../src/game.js';
import { makeDeck, cardId } from '../src/cards.js';

let persisted;
const state={storage:{async get(){return persisted},async put(k,v){persisted=structuredClone(v)},async setAlarm(){},async deleteAlarm(){}}};
const env={ADMIN_ID:'1',ALLOWED_IDS:'1,2,3'};
const c=new Club(state,env); c.schedule=async()=>{};
const call=async(uid,action,body={})=>{
  const req=new Request('https://example.com/api/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...body,uid})});
  return (await c.fetch(req)).json();
};
for(const uid of ['1','2','3']) assert.equal((await call(uid,'hello',{name:'Игрок '+uid})).ok,true);
assert.equal(c.frame('1').rooms.length,0);
let a=await call('1','createRoom',{bot:true});
const rid=a.roomId;
assert.equal(a.frame.room.owner,'1');
assert.equal((await call('1','start')).frame.game.n,2);
assert.equal((await call('2','joinRoom',{room:rid})).ok,true);
assert.equal(c.frame('2').game.mySeat,-1);
assert.ok(c.frame('2').game.hands.every(x=>x===null),'наблюдатель не видит руки');
assert.equal((await call('2','lead',{cards:['S6']})).ok,false);
assert.equal((await call('2','toggleBot')).ok,false);
assert.equal((await call('2','roomOptions',{fourEnds:false})).ok,false);
assert.equal((await call('1','roomOptions',{fourEnds:false})).ok,true);
assert.equal(c.frame('1').room.options.fourEnds,false);
assert.equal((await call('2','deleteRoom')).ok,false);
assert.equal((await call('2','leaveRoom')).ok,true);
assert.equal(c.frame('2').room,null);
assert.equal((await call('2','joinRoom',{room:rid})).ok,true);
const game=c.data.rooms[0].game;
game.score=[10,0]; game.taken=[[],makeDeck()]; finishDeal(game); c.finish(c.data.rooms[0]);
assert.equal(game.gameOver,true);
assert.equal(c.data.rooms[0].history.length,1);
let started=await call('2','start');
assert.equal(started.ok,true,'наблюдатель может начать партию без разрешения владельца');
assert.equal(started.frame.game.n,3);
assert.deepEqual(started.frame.game.score,[0,0,0]);
assert.equal(started.frame.game.mySeat,1);
assert.equal((await call('1','toggleBot')).ok,true);
assert.equal(c.frame('1').room.botEnabled,false);
assert.ok(c.frame('1').game.seats.some(s=>s.isBot),'текущая партия не меняет состав');
assert.equal((await call('2','leaveRoom')).ok,true);
assert.equal(c.frame('2').game,null);
assert.equal((await call('2','joinRoom',{room:rid})).frame.game.mySeat,1,'вернувшийся игрок управляет своей рукой');
assert.equal((await call('1','deleteRoom')).ok,true);
assert.equal(c.frame('2').room,null);
assert.equal(c.frame('1').rooms.length,0);
// Слияние одинаковых составов сохраняет историю и активную партию.
a=await call('1','createRoom',{bot:false}); const ra=a.roomId;
const b=await call('2','createRoom',{bot:false}); const rb=b.roomId;
await call('2','joinRoom',{room:ra});
c.data.rooms.find(r=>r.id===ra).history.push({id:'a',time:1,players:[]});
c.data.rooms.find(r=>r.id===rb).history.push({id:'b',time:2,players:[]});
await call('1','start');
const merged=await call('1','joinRoom',{room:rb});
assert.equal(merged.ok,true); assert.equal(merged.merged,true);
assert.equal(c.data.rooms.length,1); assert.equal(c.data.rooms[0].id,ra);
assert.equal(c.data.rooms[0].history.length,2); assert.equal(c.data.rooms[0].game.n,2);
assert.equal(c.frame('1').room.id,ra);
// Повторное открытие с тем же составом не создаёт дубликат.
const duplicate=await call('1','createRoom',{bot:true});
assert.ok(duplicate.ok);
assert.equal((await call('1','createRoom',{bot:true})).roomId,duplicate.roomId);
// Две активные партии с совпавшим составом не обрываются ради объединения.
const simultaneous = new Club({storage:{async get(){},async put(){},async setAlarm(){},async deleteAlarm(){}}},env);
await simultaneous.load(); simultaneous.schedule=async()=>{}; simultaneous.kickBotTimers=()=>{};
for (const u of ['1','2']) simultaneous.action('hello',{name:'Игрок '+u},u);
const x=simultaneous.createRoom('1',true).roomId;
const y=simultaneous.createRoom('2',true).roomId;
assert.ok(!simultaneous.start(simultaneous.data.rooms.find(r=>r.id===x),'1',{}).error);
assert.ok(!simultaneous.start(simultaneous.data.rooms.find(r=>r.id===y),'2',{}).error);
simultaneous.joinRoom('1',y); simultaneous.joinRoom('2',x);
assert.equal(simultaneous.data.rooms.length,2,'активные партии не прерываются');
const ended=simultaneous.data.rooms.find(r=>r.id===x);
ended.game.gameOver=true; ended.game.final={scores:[12,0],winners:[1],losers:[0],split:[0,100]}; ended.game.dealResult={trained:true};
simultaneous.finish(ended);
assert.equal(simultaneous.data.rooms.length,1,'комнаты объединены после завершения партии');
assert.equal(simultaneous.data.rooms[0].id,y,'продолжающаяся партия сохранена');
assert.equal(simultaneous.data.rooms[0].history.length,1);

// Таймер независим для каждой комнаты: Бруня не зависает во второй игре.
const timers = new Club({storage:{async get(){},async put(){},async setAlarm(){},async deleteAlarm(){}}},env);
await timers.load(); timers.schedule=async()=>{};
for (const u of ['1','2']) timers.action('hello',{name:'Игрок '+u},u);
const one=timers.createRoom('1',true).roomId, two=timers.createRoom('2',true).roomId;
for (const [u,rid] of [['1',one],['2',two]]) {
  const room=timers.data.rooms.find(r=>r.id===rid); timers.start(room,u,{}); const game=room.game;
  resolveCombos(game); game.turn=1; game.moveDeadline=Date.now()-1;
}
await timers.tick();
for (const room of timers.data.rooms) assert.ok(room.game.hands[1].length<4, 'бот сходил в каждой комнате');

// Старый истёкший таймер человека не должен вызвать автоход даже после обновления и alarm.
const waiting = new Club({storage:{async get(){},async put(){},async setAlarm(){throw new Error('человеку не нужен alarm')},async deleteAlarm(){}}},env);
await waiting.load();
waiting.action('hello',{name:'Игрок 1'},'1');
const wrid=waiting.createRoom('1',true).roomId;
const wr=waiting.data.rooms.find(r=>r.id===wrid);
waiting.start(wr,'1',{}); resolveCombos(wr.game);
const human=wr.game; human.turn=0; human.moveDeadline=Date.now()-60000; human.moveDeadlineFor='0:old';
const before=structuredClone(human.hands[0]);
assert.equal(waiting.frame('1').game.moveDeadline,0,'старый таймер человека не показывается');
// На диске может остаться дедлайн старой версии, включая уже истёкший alarm.
const saved=structuredClone(waiting.data);
const reloaded=new Club({storage:{async get(){return structuredClone(saved)},async put(){},async setAlarm(){throw new Error('человеку не нужен alarm')},async deleteAlarm(){}}},env);
await reloaded.alarm();
assert.deepEqual(reloaded.data.rooms[0].game.hands[0],before,'после перезапуска устаревший alarm не делает ход');
assert.equal(reloaded.data.rooms[0].game.turn,0);
await waiting.alarm();
assert.deepEqual(human.hands[0],before,'просроченный таймер не разыгрывает карты человека');
assert.equal(human.turn,0); assert.equal(human.moveDeadline,0);
assert.ok(!waiting.action('leaveRoom',{},'1').error);
human.moveDeadline=Date.now()-60000;
await waiting.alarm();
assert.deepEqual(human.hands[0],before,'ушедший игрок также сохраняет бесконечное время');
assert.equal(human.turn,0);
assert.ok(!waiting.joinRoom('1',wrid).error);
assert.equal(waiting.frame('1').game.mySeat,0,'игрок может вернуться и продолжить');
const chosen=cardId(human.hands[0][0]);
assert.ok(!waiting.action('lead',{cards:[chosen]},'1').error,'человек может ходить после ожидания');
assert.equal(human.seats[human.turn].isBot,true);
assert.ok(human.moveDeadline>Date.now(),'боту назначается автоматический ход');

// Хранилище переживает перезапуск объекта.
const again=new Club(state,env); await again.load();
assert.equal(again.data.rooms.length,c.data.rooms.length);
// При обновлении сохранённая партия предыдущей версии не удаляется.
const oldGame=createGame([{id:'1',name:'Игрок 1'},{id:'bot',name:'Бруня',isBot:true}]); oldGame.hostId='1';
persisted={players:[{id:'1',name:'Игрок 1'}],game:oldGame,bot:{name:'Бруня',xp:17},options:{fourEnds:false}};
const migrated=new Club(state,env); await migrated.load();
assert.equal(migrated.data.rooms[0].id,'legacy'); assert.equal(migrated.data.rooms[0].game.n,2); assert.equal(migrated.data.bot.xp,17);
console.log('Комнаты, доступ, наблюдение, история, объединение и перенос старой партии проверены');
