import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyTelegram, createSession, verifySession } from '../src/auth.js';

const TOKEN = 'local-test-token-not-a-real-telegram-token';
const now = 1760000000;
function signed(fields, token = TOKEN) {
  const check = Object.entries(fields).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => `${k}=${v}`).join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', key).update(check).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}
const fields = { auth_date: String(now), user: JSON.stringify({ id: 258627024, first_name: 'Тест' }), query_id: 'abc' };
const raw = signed(fields);
assert.deepEqual(await verifyTelegram(raw, TOKEN, now), { id: '258627024' });
assert.equal(await verifyTelegram(raw.replace('258627024', '212979539'), TOKEN, now), null);
assert.equal(await verifyTelegram(raw, 'different-token', now), null);
assert.equal(await verifyTelegram(raw, TOKEN, now + 86401), null);
assert.equal(await verifyTelegram(signed({ ...fields, auth_date: String(now + 31) }), TOKEN, now), null);
assert.equal(await verifyTelegram(raw + '&user=anything', TOKEN, now), null);
assert.equal(await verifyTelegram(signed({ ...fields, user: '{bad json' }), TOKEN, now), null);
assert.equal(await verifyTelegram(signed({ ...fields, user: JSON.stringify({id: 0}) }), TOKEN, now), null);
assert.equal(await verifyTelegram('', TOKEN, now), null);
const session = await createSession('258627024', TOKEN, now);
assert.deepEqual(await verifySession(session.value, TOKEN, now), { uid: '258627024', exp: session.exp });
assert.equal(await verifySession(session.value.replace('258627024', '212979539'), TOKEN, now), null);
assert.equal(await verifySession(session.value, 'wrong-token', now), null);
assert.equal(await verifySession(session.value, TOKEN, session.exp), null);
console.log('Подпись Telegram, срок и подмена ID: все проверки пройдены');
