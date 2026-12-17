// Только локальный wrangler, с вымышленным тестовым токеном.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
const base=process.argv[2]||'http://127.0.0.1:8793',token='local-test-token-not-a-real-telegram-token', users=['258627024','734454018'];
const sessions={};
async function login(uid){const fields={auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:Number(uid),first_name:'Тест'})};const check=Object.entries(fields).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join('\n');const key=createHmac('sha256','WebAppData').update(token).digest();const hash=createHmac('sha256',key).update(check).digest('hex');const r=await fetch(base+'/api/auth',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({initData:new URLSearchParams({...fields,hash}).toString()})});sessions[uid]=(await r.json()).session;assert.ok(sessions[uid]);}
async function api(uid,action,data={}){return (await fetch(base+'/api/'+action,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+sessions[uid]},body:JSON.stringify(data)})).json()}
async function frame(uid){return (await (await fetch(base+'/api/frame',{headers:{authorization:'Bearer '+sessions[uid]}})).json()).frame}
for(const u of users){await login(u);assert.ok((await api(u,'hello',{name:'Игрок'})).ok)}
let r=await api(users[0],'createRoom',{bot:true});const room=r.roomId;assert.ok(room);
assert.ok((await api(users[0],'start')).ok);
assert.ok((await api(users[1],'joinRoom',{room})).ok);
let f=await frame(users[1]);assert.equal(f.game.mySeat,-1);assert.ok(f.game.hands.every(h=>h===null));
assert.equal((await api(users[1],'start')).ok,false);assert.equal((await api(users[1],'deleteRoom')).ok,false);
await api(users[0],'ready');
for(let i=0;i<15;i++){
  f=await frame(users[0]);const g=f.game;if(g.log.some(l=>/Бруня/.test(l.text)&&(/заходит|бьёт|сбрасывает/.test(l.text))))break;
  if(g.phase==='play' && g.turn===g.mySeat){const hand=g.hands[g.mySeat];const cards=g.current?hand.slice(0,Math.min(g.current.need,hand.length)):[hand[0]];const result=await api(users[0],g.current?'respond':'lead',{cards,mode:'pass'});assert.ok(result.ok,JSON.stringify(result));}
  await new Promise(resolve=>setTimeout(resolve,600));
}
f=await frame(users[0]);assert.ok(f.game.log.some(l=>/Бруня/.test(l.text)&&(/заходит|бьёт|сбрасывает/.test(l.text))),'Бруня совершил ход');
assert.ok((await api(users[1],'leaveRoom')).ok);assert.equal((await frame(users[1])).room,null);
assert.ok((await api(users[1],'joinRoom',{room})).ok);
assert.ok((await api(users[0],'toggleBot')).ok);assert.ok((await api(users[0],'deleteRoom')).ok);assert.equal((await frame(users[1])).room,null);
console.log('HTTP: Бруня ходит, вход наблюдателем, выход, возврат и удаление комнаты проверены');
