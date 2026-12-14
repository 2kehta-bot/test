// Генерирует статический снимок интерфейса для быстрой визуальной проверки.
// node test/snapshot.mjs [uid] [out.html]
import { parseHTML } from 'linkedom';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const uid = process.argv[2] || '258627024';
const out = process.argv[3] || 'preview.html';
const src = fs.readFileSync('public/app.js', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');
const { window, document } = parseHTML('<html><head></head><body><div id="app"></div><div id="toast"></div><div id="gate" class="hidden"></div></body></html>');
window.Telegram = { WebApp: { ready(){}, expand(){}, setHeaderColor(){}, setBackgroundColor(){}, initDataUnsafe: { user: { id: Number(uid), first_name: 'Аня' } }, openTelegramLink(){} } };
window.localStorage = { _d:{}, getItem(k){return this._d[k] ?? null;}, setItem(k,v){this._d[k]=String(v);} };
window.location = { search:'', origin:BASE, hidden:false };
const env = { window, document, localStorage: window.localStorage, location: window.location,
  navigator:{}, fetch:(u,o)=>fetch(u.startsWith('http')?u:BASE+u,o), confirm:()=>true, prompt:()=>uid,
  EventSource: class { constructor(){} close(){} }, setInterval:()=>0, setTimeout, console };
new Function(...Object.keys(env), src)(...Object.values(env));
await new Promise(r=>setTimeout(r,1200));
const html = document.getElementById('app').innerHTML;
const page = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Буркозёл — preview</title><link rel="stylesheet" href="/style.css">
<style>body{max-width:520px;margin:0 auto}</style></head>
<body><div id="app">${html}</div>
<script src="/preview-cards.js"><\/script></body></html>`;
fs.writeFileSync(out, page);
console.log('готово:', out, `(${html.length} байт HTML)`);
