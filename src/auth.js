// Telegram Web App initData и короткоживущие подписанные сессии.
const enc = new TextEncoder();
const INIT_MAX_AGE = 24 * 60 * 60;
const SESSION_AGE = 8 * 60 * 60;

async function hmacKey(bytes) {
  return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function sign(key, data) {
  return new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(key), enc.encode(data)));
}
async function verify(key, data, signature) {
  return crypto.subtle.verify('HMAC', await hmacKey(key), signature, enc.encode(data));
}
function hex(bytes) { return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(''); }
function unhex(value) {
  if (!/^[0-9a-f]{64}$/i.test(value)) return null;
  return new Uint8Array(value.match(/../g).map(v => parseInt(v, 16)));
}
async function sessionKey(token) { return sign(enc.encode(token), 'burkozel-session-v1'); }

export async function verifyTelegram(initData, token, now = Math.floor(Date.now() / 1000)) {
  if (!token || typeof initData !== 'string' || initData.length > 16384) return null;
  const params = new URLSearchParams(initData);
  const fields = new Map();
  for (const [key, value] of params) {
    if (fields.has(key)) return null;
    fields.set(key, value);
  }
  const signature = unhex(fields.get('hash') || '');
  const dateString = fields.get('auth_date') || '';
  if (!signature || !/^\d+$/.test(dateString)) return null;
  const date = Number(dateString);
  if (!Number.isSafeInteger(date) || date > now + 30 || now - date > INIT_MAX_AGE) return null;
  fields.delete('hash');
  const data = [...fields].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = await sign(enc.encode('WebAppData'), token);
  if (!await verify(secret, data, signature)) return null;
  let user;
  try { user = JSON.parse(fields.get('user') || ''); } catch { return null; }
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) return null;
  return { id: String(user.id) };
}

export async function createSession(uid, token, now = Math.floor(Date.now() / 1000)) {
  const exp = now + SESSION_AGE;
  const body = `${uid}.${exp}`;
  return { value: `${body}.${hex(await sign(await sessionKey(token), body))}`, exp };
}

export async function verifySession(value, token, now = Math.floor(Date.now() / 1000)) {
  if (!token || typeof value !== 'string') return null;
  const m = /^(\d+)\.(\d+)\.([a-f0-9]{64})$/.exec(value);
  if (!m) return null;
  const expiry = Number(m[2]);
  if (!Number.isSafeInteger(expiry) || expiry <= now || expiry > now + SESSION_AGE) return null;
  if (!await verify(await sessionKey(token), `${m[1]}.${m[2]}`, unhex(m[3]))) return null;
  return { uid: m[1], exp: expiry };
}

