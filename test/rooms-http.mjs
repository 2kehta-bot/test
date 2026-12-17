// Только для локального wrangler с тестовым токеном, никогда не для рабочего бота.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
const BASE=process.argv[2] || 'http://127.0.0.1:8793', token='local-test-token-not-a-real-telegram-token';
const ids=['258627024','734454018','212979539'], sessions={};
async function login(uid) {
  const fields={auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:Number(uid),first_name:'Игрок'})};
  const check=Object.entries(fields).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join('\n');
  const key=createHmac('sha256','WebAppData').update(token).digest();
  const hash=createHmac('sha256',key).update(check).digest('hex');
  const response=await fetch(BASE+'/api/auth',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({initData:new URLSearchParams({...fields,hash}).toString()})});
  assert.equal(response.status,200); sessions[uid]=(await response.json()).session;
}
async function api(uid,action,body={}) {
  const response=await fetch(BASE+'/api/'+action,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+sessions[uid]},body:JSON.stringify(body)});
  return response.json();
}
async function frame(uid) {return (await (await fetch(BASE+'/api/frame',{headers:{authorization:'Bearer '+sessions[uid]}})).json()).frame;}
assert.equal((await fetch(BASE+'/api/frame?uid='+ids[0])).status,401);
for(const uid of ids) {await login(uid);assert.equal((await api(uid,'hello',{name:'Игрок '+uid})).ok,true);}
let res=await api(ids[0],'createRoom',{bot:false}); assert.ok(res.ok); const room=res.roomId;
for(const uid of ids.slice(1)) assert.ok((await api(uid,'joinRoom',{room})).ok);
res=await api(ids[0],'start'); assert.ok(res.ok); assert.equal(res.frame.game.n,3);
const spoof=await api(ids[1],'deleteRoom',{uid:ids[0]}); assert.equal(spoof.ok,false,'невозможно выдать себя за владельца');
assert.equal((await api(ids[1],'deleteRoom')).ok,false);
assert.equal((await api(ids[2],'start')).ok,false);
for(const uid of ids) await api(uid,'ready');
let deals=0, guard=0;
while(guard++<1800) {
  let g=(await frame(ids[0])).game;
  if(g.phase==='over') break;
  if(g.phase==='dealEnd') {assert.ok((await api(ids[0],'next')).ok); for(const uid of ids) await api(uid,'ready'); deals++;continue;}
  if(g.phase==='combos') {for(const uid of ids) await api(uid,'ready');continue;}
  assert.equal(g.phase,'play'); const who=g.seats[g.turn].id;
  const view=(await frame(who)).game, hand=view.hands[view.mySeat];
  let result;
  if(!view.current) {
    const suit=hand[0][0], cards=hand.filter(c=>c[0]===suit).slice(0,2);
    result=await api(who,'lead',{cards});
  } else {
    const base=view.current.best ? view.current.best.cards : view.current.lead.cards;
    const need=Math.min(base.length,hand.length); const combos=[];
    function build(i,arr){if(arr.length===need){combos.push([...arr]);return;} for(let j=i;j<hand.length;j++){arr.push(hand[j]);build(j+1,arr);arr.pop();}}
    build(0,[]);
    for(const cards of combos) {result=await api(who,'respond',{cards,mode:'beat'});if(result.ok)break;}
    if(!result.ok) result=await api(who,'respond',{cards:hand.slice(0,need),mode:'pass'});
  }
  assert.ok(result.ok,JSON.stringify(result.error));
}
assert.ok(guard<1800,'партия завершилась');
let f=await frame(ids[0]);assert.equal(f.game.phase,'over');assert.equal(f.room.history.length,1);
assert.ok((await api(ids[1],'start')).ok,'новая партия без разрешения создателя');
f=await frame(ids[1]);assert.deepEqual(f.game.score,[0,0,0]);assert.equal(f.room.history.length,1);
assert.ok((await api(ids[0],'deleteRoom')).ok);
assert.equal((await frame(ids[1])).room,null);
console.log(`HTTP: три игрока, ${deals+1} сдач до финала, история, новая партия и удаление проверены`);
