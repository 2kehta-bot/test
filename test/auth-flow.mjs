// Запуск: node test/auth-flow.mjs http://127.0.0.1:8792
// Локальный сервер должен использовать указанный ниже вымышленный тестовый токен.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
const base = process.argv[2] || 'http://127.0.0.1:8792';
const token = 'local-test-token-not-a-real-telegram-token';
const ids = { admin: '212979539', alice: '258627024', observer: '734454018', stranger: '999999999' };
function initData(uid) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({id: Number(uid), first_name:'Тест'}) };
  const check = Object.entries(fields).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${k}=${v}`).join('\n');
  const key = createHmac('sha256','WebAppData').update(token).digest();
  const hash = createHmac('sha256',key).update(check).digest('hex');
  return new URLSearchParams({...fields, hash}).toString();
}
async function login(uid) {
  const response = await fetch(base + '/api/auth', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({initData:initData(uid)}) });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.uid, uid);
  return result.session;
}
const post = async (path, cookie, body, extra = {}) => fetch(base + '/api/' + path, {method:'POST',headers:{'content-type':'application/json', authorization: `Bearer ${cookie}`, ...extra},body:JSON.stringify(body)});
const get = (path, cookie) => fetch(base + '/api/' + path,{headers:{authorization: `Bearer ${cookie}`}});
assert.equal((await get('frame?uid='+ids.admin, '')).status, 401);
assert.equal((await get('stream?uid='+ids.admin, '')).status, 401);
assert.equal((await post('auth', '', {initData: initData(ids.alice).replace(ids.alice, ids.admin)})).status, 401);
const alice = await login(ids.alice), admin = await login(ids.admin), observer = await login(ids.observer), stranger = await login(ids.stranger);
assert.equal((await get('frame?uid='+ids.admin, stranger)).status, 403);
assert.equal((await get('stream?uid='+ids.admin, stranger)).status, 403);
assert.equal((await (await post('admin', stranger, {uid:ids.admin,cmd:'reset'})).json()).ok, false);
assert.equal((await post('admin', admin, {cmd:'reset'}, {origin:'https://evil.example'})).status, 403);
await post('admin', admin, {cmd:'reset'});
assert.equal((await (await post('hello', alice, {uid:ids.admin, name:'Алиса'})).json()).frame.me, ids.alice);
assert.equal((await (await post('hello', admin, {uid:ids.admin, name:'Админ'})).json()).frame.me, ids.admin);
assert.equal((await (await post('admin', alice, {uid:ids.admin,cmd:'reset'})).json()).ok, false);
const start = await (await post('start', alice, {seats:[{id:ids.alice},{id:ids.admin}]})).json();
assert.equal(start.ok,true);
const self = await (await get('frame?uid='+ids.admin, alice)).json();
assert.equal(self.frame.me, ids.alice);
assert.equal(self.frame.game.mySeat, 0);
assert.ok(self.frame.game.hands[0]);
assert.equal(self.frame.game.hands[1], null);
const watching = await (await get('frame?uid='+ids.admin, observer)).json();
assert.equal(watching.frame.game.mySeat, -1);
assert.ok(watching.frame.game.hands.every(hand => hand === null));
// Поток также использует подтверждённую личность, даже при чужом uid в URL.
const abort = new AbortController();
const stream = await fetch(base + '/api/stream?uid=' + ids.admin, {headers:{authorization:`Bearer ${alice}`}, signal:abort.signal});
assert.equal(stream.status, 200);
const reader = stream.body.getReader();
const decoder = new TextDecoder();
let received = '';
while (!received.includes('"init":true')) {
  const part = await reader.read();
  assert.equal(part.done, false);
  received += decoder.decode(part.value, {stream:true});
}
assert.ok(received.includes('"me":"' + ids.alice + '"'));
// Удаление участника немедленно закрывает доступ к кадру и потоку.
assert.equal((await (await post('admin', admin, {cmd:'remove',id:ids.alice})).json()).ok, true);
assert.equal((await get('frame', alice)).status, 403);
assert.equal((await get('stream', alice)).status, 403);
let closed = false;
for (let i = 0; i < 5; i++) {
  const part = await Promise.race([reader.read(), new Promise((_, reject) => setTimeout(() => reject(new Error('Поток не закрыт')), 3000))]);
  if (part.done) { closed = true; break; }
}
assert.equal(closed, true);
abort.abort();
await post('admin', admin, {cmd:'add',id:ids.alice});
console.log('API: подпись, whitelist, подмена ID, приватная рука, удаление доступа и CSRF проверены');
