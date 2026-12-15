import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').replace(/\nboot\(\);\s*$/, '\n');
const calls = [];
const context = vm.createContext({
  window: {Telegram:{WebApp:{initData:'signed-data', initDataUnsafe:{user:{id:212979539,first_name:'Тест'}}, ready(){}, expand(){}}}},
  document: {addEventListener(){}, getElementById(){return null;}},
  localStorage:{getItem(){return null;},setItem(){}},
  location:{search:'',origin:'https://example.test'},
  URLSearchParams, setInterval(){}, console,
  fetch: async (url, options) => {
    calls.push({url,options});
    return {status:200, json: async () => url === '/api/auth'
      ? {ok:true,uid:'258627024',session:'signed-session'}
      : {ok:true}};
  },
});
vm.runInContext(source, context);
vm.runInContext('connect = () => {}', context);
await vm.runInContext('boot()', context);
assert.equal(vm.runInContext('S.me', context), '258627024');
assert.equal(calls[0].url,'/api/auth');
assert.equal(JSON.parse(calls[0].options.body).initData,'signed-data');
assert.equal(calls[1].url,'/api/hello');
assert.equal(calls[1].options.headers.authorization,'Bearer signed-session');
assert.equal(JSON.parse(calls[1].options.body).uid,'258627024');
console.log('Клиент использует ID сервера и подписанную сессию');
