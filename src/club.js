import { createGame, nextDeal, lead, respond, resolveCombos, declareCombo, leadOptions, beatOptions, mustPlayCount, publicGame } from './game.js';
import { botMove, botCombo, observeDeal, rememberOpponent, newBotState, DEFAULT_BRAIN } from './bot.js';
import { cardId } from './cards.js';

const OPTIONS = { fourEnds: true, closedDump: false, combosEnabled: true };
const uidOf = m => String(m.uid || '');
const text = s => String(s || '').replace(/[<>&\n\r\t]/g, ' ').trim().slice(0, 24);
const inProgress = r => !!r.game && !r.game.gameOver;
const keyOf = r => [...r.members].sort().join(',') + (r.botEnabled ? '|bot' : '|no-bot');
const id = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);

// Все комнаты хранятся в одном Durable Object: команды и объединения атомарны.
export class Club {
  constructor(state, env) { this.state = state; this.env = env; this.data = null; this.loading = null; this.lock = Promise.resolve(); this.timer = null; }
  async serial(fn) { const p = this.lock.then(fn, fn); this.lock = p.catch(() => {}); return p; }
  async load() {
    if (this.data) return;
    if (this.loading) return this.loading;
    this.loading = this.loadData();
    try { await this.loading; } finally { this.loading = null; }
  }
  async loadData() {
    const old = await this.state.storage.get('club') || {};
    const bot = old.bot || {};
    this.data = { players: Array.isArray(old.players) ? old.players : [], allowed: old.allowed ?? null,
      bot: { ...newBotState(bot.name || 'Бруня'), ...bot, brain: { ...DEFAULT_BRAIN, ...(bot.brain || {}) } },
      rooms: Array.isArray(old.rooms) ? old.rooms : [], current: old.current || {}, version: old.version || 0 };
    // Не уничтожаем старую действующую партию при переходе на комнаты.
    if (!Array.isArray(old.rooms) && old.game) {
      const g = old.game;
      const members = [...new Set(g.seats.filter(s => !s.isBot).map(s => String(s.id)))];
      const owner = String(g.hostId || members[0] || this.env.ADMIN_ID || '');
      if (g.phase === 'combos' && !g.comboDeadline) g.comboDeadline=Date.now()+8000;
      this.data.rooms.push({ id:'legacy', owner, members, botEnabled:g.seats.some(s => s.isBot),
        options:{ ...OPTIONS, ...(old.options || {}) }, game:g, history:[], createdAt:Date.now() });
      this.setDeadline(this.data.rooms[this.data.rooms.length - 1]);
    }
  }
  async save() { await this.state.storage.put('club', this.data); }
  allowedIds() { return (Array.isArray(this.data.allowed) ? this.data.allowed : String(this.env.ALLOWED_IDS || '').split(',')).map(x => String(x).trim()).filter(Boolean); }
  can(uid) { return this.allowedIds().includes(uid); }
  isAdmin(uid) { return uid === String(this.env.ADMIN_ID || ''); }
  player(uid) { return this.data.players.find(p => String(p.id) === uid); }
  name(uid) { return uid === 'bot' ? this.data.bot.name : (this.player(uid)?.name || uid); }
  async fetch(req) {
    await this.load();
    const url = new URL(req.url);
    const q = Object.fromEntries(url.searchParams);
    let body = {};
    if (req.method === 'POST') { try { body = await req.json(); } catch {} }
    const m = { ...q, ...body }, uid = uidOf(m), action = url.pathname.slice('/api/'.length);
    if (!this.can(uid)) return Response.json({ok:false, denied:'Клуб закрыт. Ваш Telegram ID не в списке.'}, {status:403});
    if (action === 'frame') {
      const player=this.player(uid); if(player) player.lastSeen=Date.now();
      return Response.json({ok:true,frame:this.frame(uid)}, {headers:{'cache-control':'no-store'}});
    }
    return this.serial(async () => {
      try {
        const result = this.action(action, m, uid) || {};
        if (result.error) return Response.json({ok:false,...result});
        this.data.version++;
        await this.save();
        await this.schedule();
        return Response.json({ok:true,...result,frame:this.frame(uid)}, {headers:{'cache-control':'no-store'}});
      } catch (e) { return Response.json({ok:false,error:String(e.message || e)}, {status:500}); }
    });
  }
  action(action, m, uid) {
    if (action === 'hello') {
      let p = this.player(uid); if (!p) { p = {id:uid}; this.data.players.push(p); }
      p.name = text(m.name) || 'Игрок'; p.photo = typeof m.photo === 'string' ? m.photo.slice(0, 2048) : ''; p.lastSeen = Date.now();
      return {};
    }
    if (action === 'state' || action === 'ping') { const p=this.player(uid); if(p) p.lastSeen=Date.now(); return {}; }
    if (!this.player(uid)) return {error:'Сначала откройте клуб заново.'};
    if (action === 'admin') return this.admin(m,uid);
    if (action === 'createRoom') return this.createRoom(uid, m.bot === true);
    if (action === 'joinRoom') return this.joinRoom(uid,String(m.room || ''));
    const r = this.data.rooms.find(x => x.id === this.data.current[uid]);
    if (action === 'leaveRoom') {
      if (!r) { delete this.data.current[uid]; return {}; }
      const previous = [...r.members];
      r.members = r.members.filter(x => x !== uid);
      const result = this.mergeDuplicates(r);
      if (result.error) { r.members = previous; return result; }
      delete this.data.current[uid];
      return result;
    }
    if (!r || !r.members.includes(uid)) return {error:'Войдите в комнату.'};
    if (action === 'deleteRoom') {
      if (r.owner !== uid) return {error:'Удалить комнату может только её создатель.'};
      this.data.rooms = this.data.rooms.filter(x => x.id !== r.id);
      for (const u of Object.keys(this.data.current)) if (this.data.current[u] === r.id) delete this.data.current[u];
      return {};
    }
    if (action === 'toggleBot') {
      if (r.owner !== uid) return {error:'Изменять состав бота может только создатель комнаты.'};
      const previous = r.botEnabled;
      r.botEnabled = !previous;
      const merged = this.mergeDuplicates(r);
      if (merged.error) r.botEnabled = previous;
      return merged;
    }
    if (action === 'roomOptions') {
      if (r.owner !== uid) return {error:'Настройки меняет только создатель комнаты.'};
      if (typeof m.fourEnds === 'boolean') r.options.fourEnds = m.fourEnds;
      if (typeof m.closedDump === 'boolean') r.options.closedDump = m.closedDump;
      return {};
    }
    if (action === 'start') return this.start(r, uid, m);
    const g = r.game;
    if (!g) return {error:'Партия ещё не начата.'};
    const seat = g.seats.findIndex(s => String(s.id) === uid && !s.isBot);
    if (seat < 0) return {error:'Вы наблюдаете. Сесть за стол можно в следующей партии.'};
    let out;
    if (action === 'combo') out = declareCombo(g,seat,m.kind);
    else if (action === 'ready') {
      if (g.phase !== 'combos') return {error:'Окно комбинаций закрыто.'};
      g.comboReady[seat] = true;
      if (g.seats.every((s,i)=>s.isBot || g.comboReady[i])) resolveCombos(g);
      out = {};
    } else if (action === 'lead') out = lead(g,seat,m.cards);
    else if (action === 'respond') out = respond(g,seat,m.cards,m.mode === 'beat' ? 'beat' : 'pass');
    else if (action === 'next') {
      if (g.phase !== 'dealEnd') return {error:'Следующая сдача пока недоступна.'};
      out = nextDeal(g); this.botCombo(g);
    } else return {error:'Неизвестное действие.'};
    if (out?.error) return {error:out.error};
    this.finish(r); this.setDeadline(r);
    return {};
  }
  createRoom(uid, botEnabled) {
    const existing = this.data.rooms.find(r => keyOf(r) === keyOf({members:[uid],botEnabled}));
    if (existing) return this.joinRoom(uid,existing.id);
    const r = {id:id(),owner:uid,members:[uid],botEnabled,options:{...OPTIONS},game:null,history:[],createdAt:Date.now()};
    this.data.rooms.push(r); this.data.current[uid]=r.id; return {roomId:r.id};
  }
  joinRoom(uid, roomId) {
    const r = this.data.rooms.find(x => x.id === roomId);
    if (!r) return {error:'Комната не найдена или удалена.'};
    if (!r.members.includes(uid)) {
      if (r.members.length >= 3) return {error:'В комнате уже три человека.'};
      r.members.push(uid);
      const result = this.mergeDuplicates(r);
      if (result.error) { r.members = r.members.filter(x=>x!==uid); return result; }
      this.data.current[uid] = result.roomId || r.id;
      return result;
    }
    this.data.current[uid] = r.id; return {roomId:r.id};
  }
  mergeDuplicates(room) {
    if (!room.members.length) return {};
    let other = this.data.rooms.find(x => x.id !== room.id && keyOf(x) === keyOf(room));
    if (!other) return {};
    // Не уничтожаем ни одну текущую игру: объединение завершится, когда одна из них закончится.
    if (inProgress(room) && inProgress(other)) return {};
    // Никогда не уничтожаем активную партию. Иначе сохраняем более старую комнату.
    const keep = inProgress(room) ? room : inProgress(other) ? other : (room.createdAt <= other.createdAt ? room : other);
    const drop = keep === room ? other : room;
    const history = [...(keep.history || []), ...(drop.history || [])];
    keep.history = [...new Map(history.map(h=>[h.id,h])).values()].sort((a,b)=>a.time-b.time);
    this.data.rooms = this.data.rooms.filter(x=>x.id !== drop.id);
    for (const u of Object.keys(this.data.current)) if (this.data.current[u] === drop.id) this.data.current[u] = keep.id;
    return {roomId:keep.id, merged:true};
  }
  start(r, uid, m) {
    if (inProgress(r)) return {error:'Партия уже идёт.'};
    const members = r.members.filter(u => this.can(u) && this.player(u));
    const n = members.length + Number(r.botEnabled);
    if (n < 2 || n > 4) return {error:'Для партии нужно от двух до четырёх игроков. Позовите друга или добавьте Бруню.'};
    const seats = members.map(u=>({id:u,name:this.name(u),photo:this.player(u)?.photo || '',isBot:false}));
    if (r.botEnabled) seats.push({id:'bot',name:this.data.bot.name,isBot:true});
    if (r.game?.gameOver) this.recordResult(r);
    // Только создатель меняет настройки через roomOptions.
    r.game = createGame(seats,r.options); r.game.matchId=id(); r.game.hostId=uid;
    this.botCombo(r.game); this.setDeadline(r); return {};
  }
  botCombo(g) { const i=g.seats.findIndex(s=>s.isBot); if(i>=0 && g.phase==='combos') {const k=botCombo(g,i,{brain:this.data.bot.brain}); if(k) declareCombo(g,i,k);} }
  finish(r) {
    const g=r.game;
    if (!g?.dealResult) return;
    if (!g.dealResult.trained) {
      g.dealResult.trained=true; const i=g.seats.findIndex(s=>s.isBot);
      if(i>=0) {
        this.data.bot=observeDeal(this.data.bot,g.dealResult.penalties[i],g.dealResult.points[i]).state;
        g.seats.forEach((s,j)=>{if(!s.isBot) this.data.bot=rememberOpponent(this.data.bot,s.id,{penalty:g.dealResult.penalties[j],points:g.dealResult.points[j]});});
      }
    }
    if(g.gameOver) { this.recordResult(r); this.mergeDuplicates(r); }
  }
  recordResult(r) {
    const g=r.game; if(!g?.gameOver || !g.final) return;
    g.matchId ||= 'legacy-'+r.id;
    r.history ||= [];
    if (!r.history.some(h=>h.id===g.matchId)) r.history.push({id:g.matchId,time:Date.now(),
      players:g.seats.map((s,i)=>({id:String(s.id),name:s.name,score:g.final.scores[i],won:g.final.winners.includes(i)}))});
  }
  setDeadline(r) {
    const g=r.game; if(!g) return;
    if(g.phase==='combos' && !g.comboDeadline) g.comboDeadline=Date.now()+8000;
    if(g.phase==='play') {
      const k=`${g.turn}:${g.trickNo}:${g.current?.order?.length ?? 0}`;
      if (g.seats[g.turn]?.isBot) {
        if(g.moveDeadlineFor!==k || !g.moveDeadline) {g.moveDeadlineFor=k; g.moveDeadline=Date.now()+1100;}
      } else { g.moveDeadline=0; g.moveDeadlineFor=null; }
    }
  }
  async schedule() {
    if(this.timer) clearTimeout(this.timer);
    let earliest=Infinity;
    for(const r of this.data.rooms) { const g=r.game; if(!g) continue;
      if(g.phase==='combos' && g.comboDeadline) earliest=Math.min(earliest,g.comboDeadline);
      if(g.phase==='play' && g.seats[g.turn]?.isBot && g.moveDeadline) earliest=Math.min(earliest,g.moveDeadline);
    }
    if(!Number.isFinite(earliest)) { if(this.state.storage.deleteAlarm) await this.state.storage.deleteAlarm(); return; }
    const delay=Math.max(50,earliest-Date.now());
    this.timer=setTimeout(()=>this.tick().catch(()=>{}),delay);
    if(this.state.storage.setAlarm) await this.state.storage.setAlarm(Date.now()+delay+100);
  }
  async alarm() { await this.load(); await this.tick(); }
  async tick() { return this.serial(async()=>{
    await this.load(); let changed=false;
    for(const r of this.data.rooms) {
      const g=r.game; if(!g) continue;
      if(g.phase==='combos' && g.comboDeadline && Date.now()>=g.comboDeadline) {resolveCombos(g); changed=true;}
      if(g.phase==='play' && g.seats[g.turn]?.isBot && g.moveDeadline && Date.now()>=g.moveDeadline) {
        const seat=g.turn, move=botMove(g,seat,{brain:this.data.bot.brain});
        if(move) {const res=move.kind==='lead'?lead(g,seat,move.ids):respond(g,seat,move.ids,move.kind);
          if(res.error) { const hand=g.hands[seat]; if(!g.current) {const opt=leadOptions(g,seat)[0]; if(opt) lead(g,seat,opt);}
            else {const opt=beatOptions(g,seat)[0]; respond(g,seat,opt || hand.slice(0,mustPlayCount(g,seat)).map(cardId),opt?'beat':'pass');} }
        }
        changed=true;
      }
      this.finish(r); this.setDeadline(r);
    }
    if(changed) {this.data.version++; await this.save();} await this.schedule();
  }); }
  admin(m,uid) {
    if(!this.isAdmin(uid)) return {error:'Только администратор.'};
    const list=this.allowedIds();
    if(m.cmd==='add') {const x=String(m.id || ''); if(!/^\d+$/.test(x)) return {error:'Нужен числовой Telegram ID.'}; if(!list.includes(x)) list.push(x); this.data.allowed=list;}
    else if(m.cmd==='remove') {if(String(m.id)===uid) return {error:'Нельзя удалить собственный ID.'}; this.data.allowed=list.filter(x=>x!==String(m.id));}
    else if(m.cmd==='renameBot') this.data.bot.name=text(m.name)||'Бруня';
    else if(m.cmd==='resetBot') this.data.bot=newBotState(this.data.bot.name);
    else return {error:'Неизвестная команда.'};
    return {};
  }
  frame(uid) {
    const r=this.data.rooms.find(x=>x.id===this.data.current[uid] && x.members.includes(uid));
    const summary=x=>({id:x.id,owner:x.owner,ownerName:this.name(x.owner),members:x.members.map(u=>({id:u,name:this.name(u)})),
      botEnabled:x.botEnabled,options:x.options,phase:x.game ? (x.game.gameOver?'over':'playing') : 'waiting', games:(x.history || []).length});
    const g=r?.game; const seat=g ? g.seats.findIndex(s=>String(s.id)===uid && !s.isBot) : -1;
    const game=g ? {...publicGame(g,seat),mySeat:seat,botSeat:(()=>{const i=g.seats.findIndex(s=>s.isBot);return i<0?null:i;})(),
      hostId:g.hostId,moveDeadline:g.seats[g.turn]?.isBot ? (g.moveDeadline||0) : 0,comboDeadline:g.comboDeadline||0,
      seats:g.seats.map(s=>({id:s.id,name:s.name,isBot:s.isBot,photo:this.player(String(s.id))?.photo||''}))} : null;
    return {v:this.data.version,me:uid,isAdmin:this.isAdmin(uid),allowedCount:this.allowedIds().length,
      allowed:this.isAdmin(uid)?this.allowedIds():undefined,players:this.data.players.filter(p=>this.can(String(p.id))).map(p=>({id:String(p.id),name:p.name,online:Date.now()-(p.lastSeen||0)<45000})),
      bot:{name:this.data.bot.name}, rooms:this.data.rooms.map(summary),room:r?{...summary(r),history:r.history||[]}:null,game,serverTime:Date.now()};
  }
}
