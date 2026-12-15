// ─────────────────────────────────────────────────────────────
//  Durable Object «Club» — единственный сервер стола.
//  Хранит состояние в storage, рассылает его в SSE-потоки,
//  крутит таймеры бота и автоходов.
// ─────────────────────────────────────────────────────────────

import {
  createGame, startDeal, nextDeal, lead, respond, canLead, leadOptions,
  beatOptions, mustPlayCount, currentBase, resolveCombos, declareCombo,
  playerCombos, publicGame, findCombos, SCORE_LIMIT, HAND_SIZE, COMBO_INFO,
} from './game.js';
import { botMove, botCombo, observeDeal, rememberOpponent, newBotState, levelFor, DEFAULT_BRAIN, BRAIN_LABELS } from './bot.js';
const BRAIN_LABELS_FOR_LOG = BRAIN_LABELS;
import { cardId, cardsNames, SUIT_SYMBOL, SUIT_NAME, cardFromId } from './cards.js';

function emptyState() {
  return {
    players: [],
    game: null,
    bot: null,
    options: { fourEnds: true, closedDump: false, combosEnabled: true },
    allowed: null,
    usedIds: [],
    lastSeen: {},
    version: 0,
    chatId: null,
  };
}

export class Club {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.data = null;
    this.streams = new Set();
    this.timer = null;
    this.lock = Promise.resolve();
  }

  async load() {
    if (this.data) return this.data;
    const saved = await this.state.storage.get('club');
    this.data = emptyState();
    if (saved) {
      for (const k of Object.keys(saved)) this.data[k] = saved[k];
    }
    this.data.options = { fourEnds: true, closedDump: false, combosEnabled: true, ...(saved && saved.options) };
    if (!Array.isArray(this.data.players)) this.data.players = [];
    if (!Array.isArray(this.data.usedIds)) this.data.usedIds = [];
    if (!this.data.lastSeen) this.data.lastSeen = {};
    const bot = this.data.bot || {};
    this.data.bot = { ...newBotState(bot.name || 'Бруня'), ...bot, brain: { ...DEFAULT_BRAIN, ...(bot.brain || {}) } };
    return this.data;
  }

  async save() {
    await this.state.storage.put('club', this.data);
  }

  /** Сериализуем обработку действий: Durable Object может получить запросы пачкой. */
  async serial(fn) {
    const run = this.lock.then(fn, fn);
    this.lock = run.then(() => {}, () => {});
    return run;
  }

  // ── HTTP внутри объекта ───────────────────────────────────
  async fetch(request) {
    const url = new URL(request.url);
    await this.load();

    if (url.pathname === '/api/stream' || url.pathname === '/api/frame') {
      const access = this.checkAccess(url.searchParams.get('uid'));
      if (!access.ok) return new Response(JSON.stringify({ ok: false, denied: access.error }), {
        status: 403, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      });
      if (url.pathname === '/api/stream') return this.handleStream(request);
      return this.handleFrame(url);
    }

    let body = {};
    if (request.method === 'POST') {
      try { body = await request.json(); } catch { body = {}; }
    }
    const q = Object.fromEntries(url.searchParams);
    const msg = { ...q, ...body };

    const action = url.pathname.replace('/api/', '');
    try {
      const out = await this.serial(() => this.handleAction(action, msg));
      const ok = !out || (!out.error && !out.denied);
      return new Response(JSON.stringify({ ok, ...out }), {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      });
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }), {
        status: 400,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }
  }

  // ── Доступ ────────────────────────────────────────────────
  allowedIds() {
    if (this.data.allowed) return this.data.allowed.map(String);
    const raw = this.env.ALLOWED_IDS || '';
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
  }

  adminId() {
    return String(this.env.ADMIN_ID || '');
  }

  checkAccess(id) {
    const uid = String(id || '');
    if (!uid) return { ok: false, error: 'Нет ID' };
    const list = this.allowedIds();
    if (!list.length) return { ok: false, error: 'Список доступа пуст. Обратитесь к администратору.' };
    if (list.includes(uid)) return { ok: true, uid };
    // одноразовые ссылки
    if (this.data.usedIds.includes(uid)) return { ok: false, error: 'Ссылка одноразовая — уже использована' };
    return { ok: false, error: 'Этот клуб закрыт. Ваш Telegram ID не в списке.' };
  }

  // ── Роутер действий ───────────────────────────────────────
  async handleAction(action, m) {
    const uid = String(m.uid || '');
    const access = this.checkAccess(uid);
    if (!access.ok) return { denied: access.error };

    const p = this.player(uid);
    if (p) {
      p.lastSeen = Date.now();
      this.data.lastSeen[uid] = p.lastSeen;
    }

    switch (action) {
      case 'hello': return this.actHello(m, uid);
      case 'state': return { frame: this.frame(uid) };
      case 'seat': return this.actSeat(m, uid);
      case 'start': return this.actStart(m, uid);
      case 'lead': return this.actLead(m, uid);
      case 'respond': return this.actRespond(m, uid);
      case 'combo': return this.actCombo(m, uid);
      case 'ready': return this.actReady(m, uid);
      case 'next': return this.actNext(m, uid);
      case 'leave': return this.actLeave(m, uid);
      case 'options': return this.actOptions(m, uid);
      case 'admin': return this.actAdmin(m, uid);
      case 'claim': return this.actClaim(m, uid);
      case 'ping': return {};
      default: return { error: 'unknown action ' + action };
    }
  }

  player(uid) {
    return this.data.players.find((x) => x.id === uid) || null;
  }

  isOnline(uid) {
    const p = this.player(uid);
    return !!p && Date.now() - (this.data.lastSeen[uid] || p.lastSeen || 0) < 45_000;
  }

  // ── Действия ──────────────────────────────────────────────
  actHello(m, uid) {
    const name = cleanName(m.name) || 'Игрок';
    let p = this.player(uid);
    if (!p) {
      p = {
        id: uid, name, photo: m.photo || '', seat: null, lastSeen: Date.now(),
        joinedAt: Date.now(), isBot: false, online: true,
      };
      this.data.players.push(p);
    } else {
      p.name = name;
      p.photo = m.photo || p.photo;
      p.online = true;
    }
    this.data.lastSeen[uid] = Date.now();
    return this.after('hello', uid);
  }

  actSeat(m, uid) {
    const p = this.player(uid);
    if (!p) return { error: 'Сначала зайдите в клуб' };
    return this.after('seat', uid);
  }

  actStart(m, uid) {
    const p = this.player(uid);
    if (!p) return { error: 'Сначала зайдите в клуб' };
    if (this.data.game && !this.data.game.gameOver) {
      return { error: 'Партия уже идёт. Сначала доиграйте её.' };
    }
    // Новый интерфейс собирает всех участников онлайн на сервере. Старые клиенты
    // по-прежнему могут передавать список мест; бот у них включён по умолчанию.
    const mode = m.mode;
    let seats;
    let withBot;
    if (mode === 'bot') {
      seats = [{ id: uid }];
      withBot = true;
    } else if (mode === 'online') {
      withBot = m.withBot !== false;
      seats = [p, ...this.data.players.filter((player) =>
        player.id !== uid && this.checkAccess(player.id).ok && this.isOnline(player.id)
      )].map((player) => ({ id: player.id }));
    } else if (mode === undefined) {
      seats = m.seats;
      withBot = m.withBot !== false;
    } else return { error: 'Неизвестный режим игры' };
    if (!Array.isArray(seats) || seats.length < 1 || seats.length > 3 || seats.length + Number(withBot) < 2) {
      return { error: 'Нужно от двух до четырёх участников: позовите друга или добавьте бота.' };
    }
    const seatIds = seats.map((s) => String(s?.id || ''));
    if (!seatIds.includes(uid) || new Set(seatIds).size !== seatIds.length) {
      return { error: 'Выберите себя и разных игроков' };
    }
    for (const s of seats) {
      if (!this.player(String(s.id)) || !this.checkAccess(s.id).ok) return { error: 'Кто-то из игроков не в клубе' };
    }
    const opts = {
      fourEnds: m.fourEnds === undefined ? this.data.options.fourEnds : m.fourEnds !== false,
      closedDump: m.closedDump === undefined ? this.data.options.closedDump : !!m.closedDump,
      combosEnabled: m.combosEnabled === undefined ? this.data.options.combosEnabled : m.combosEnabled !== false,
    };
    const players = seats.map((s) => {
      const pl = this.player(String(s.id));
      return { id: pl.id, name: pl.name, isBot: false, photo: pl.photo || '' };
    });
    if (withBot) players.push({ id: 'bot', name: this.data.bot.name, isBot: true, photo: '' });
    this.data.options = opts;
    this.data.game = createGame(players, opts);
    const g = this.data.game;
    g.botSeat = withBot ? players.length - 1 : null;
    g.hostId = uid;
    g.botName = this.data.bot.name;
    // свежая колода — свежий лог
    g.log = [];
    logEvent(g, `Стол накрыт: ${seats.length} чел.${withBot ? ` + ${this.data.bot.name} 🐐` : ''}.`);
    if (opts.closedDump) logEvent(g, 'Сброс — рубашкой вниз.');
    this.botComboStart(g);
    this.kickBotTimers();
    this.schedule();
    return this.after('start', uid);
  }

  actLead(m, uid) {
    const g = this.data.game;
    if (!g || g.gameOver) return { error: 'Партия не идёт' };
    const seat = this.seatOf(g, uid);
    if (seat < 0) return { error: 'Вы не за столом' };
    if (g.phase === 'combos') this.finishCombos(g);
    if (g.phase !== 'play') return { error: 'Сейчас не время ходить' };
    if (g.turn !== seat) return { error: 'Сейчас не ваш ход' };
    const ids = normIds(m.cards);
    const res = lead(g, seat, ids);
    if (res.error) return { error: res.error };
    this.afterTrickMaybe(g);
    this.kickBotTimers();
    return this.after('lead', uid, res);
  }

  actRespond(m, uid) {
    const g = this.data.game;
    if (!g || g.gameOver) return { error: 'Партия не идёт' };
    const seat = this.seatOf(g, uid);
    if (seat < 0) return { error: 'Вы не за столом' };
    if (g.phase !== 'play') return { error: 'Сейчас не ваш ход' };
    if (g.turn !== seat) return { error: 'Сейчас не ваш ход' };
    const ids = normIds(m.cards);
    const mode = m.mode === 'beat' ? 'beat' : 'pass';
    const res = respond(g, seat, ids, mode);
    if (res.error) return { error: res.error };
    this.afterTrickMaybe(g);
    this.kickBotTimers();
    return this.after('respond', uid, res);
  }

  actCombo(m, uid) {
    const g = this.data.game;
    if (!g) return { error: 'Партия не идёт' };
    const seat = this.seatOf(g, uid);
    if (seat < 0) return { error: 'Вы не за столом' };
    const res = declareCombo(g, seat, m.kind);
    if (res.error) return { error: res.error };
    this.kickBotTimers();
    return this.after('combo', uid, res);
  }

  actReady(m, uid) {
    const g = this.data.game;
    if (!g) return { error: 'Партия не идёт' };
    const seat = this.seatOf(g, uid);
    if (seat < 0) return { error: 'Вы не за столом' };
    if (g.phase === 'combos') {
      g.comboReady[seat] = true;
      this.maybeFinishCombos(g);
    }
    this.kickBotTimers();
    return this.after('ready', uid);
  }

  actNext(m, uid) {
    const g = this.data.game;
    if (!g) return { error: 'Партия не идёт' };
    if (g.gameOver) {
      this.data.game = null;
      logEvent(null, 'Партия окончена, стол свободен.');
      return this.after('next', uid);
    }
    if (g.phase !== 'dealEnd') return { error: 'Сейчас не между сдачами' };
    if (this.seatOf(g, uid) < 0 && uid !== g.hostId) return { error: 'Только игрок за столом' };
    g.dealResult.acked = true;
    const prevDeal = g.deal;
    nextDeal(g);
    if (g.deal !== prevDeal + 1) return { error: 'Не удалось начать новую сдачу' };
    g.log = [];
    logEvent(g, `Сдача ${g.deal}. Козырь ${SUIT_SYMBOL[g.trump]}.`);
    this.botComboStart(g);
    this.kickBotTimers();
    return this.after('next', uid);
  }

  actLeave(m, uid) {
    const g = this.data.game;
    if (g && !g.gameOver) {
      const seat = this.seatOf(g, uid);
      if (seat >= 0) return { error: 'Нельзя выйти посреди партии — доиграйте сдачу' };
    }
    this.data.players = this.data.players.filter((p) => p.id !== uid);
    return this.after('leave', uid);
  }

  actOptions(m, uid) {
    if (!this.isAdmin(uid)) return { error: 'Только админ' };
    if (m.fourEnds !== undefined) this.data.options.fourEnds = !!m.fourEnds;
    if (m.closedDump !== undefined) this.data.options.closedDump = !!m.closedDump;
    if (m.combosEnabled !== undefined) this.data.options.combosEnabled = !!m.combosEnabled;
    return this.after('options', uid);
  }

  actAdmin(m, uid) {
    if (!this.isAdmin(uid)) return { error: 'Только админ' };
    const cmd = m.cmd;
    if (cmd === 'add' && m.id) {
      const list = this.allowedIds();
      if (!list.includes(String(m.id))) list.push(String(m.id));
      this.data.allowed = list;
    }
    if (cmd === 'remove' && m.id) {
      this.data.allowed = this.allowedIds().filter((x) => x !== String(m.id));
    }
    if (cmd === 'reset') {
      this.data.players = [];
      this.data.game = null;
      this.data.usedIds = [];
      this.data.bot = newBotState(this.data.bot.name);
    }
    if (cmd === 'renameBot' && m.name) {
      this.data.bot.name = cleanName(m.name).slice(0, 16) || 'Бруня';
      if (this.data.game) this.data.game.botName = this.data.bot.name;
    }
    if (cmd === 'resetBot') this.data.bot = newBotState(this.data.bot.name);
    if (cmd === 'kick' && m.id) {
      this.data.players = this.data.players.filter((p) => p.id !== String(m.id));
    }
    return this.after('admin', uid);
  }

  actClaim(m, uid) {
    if (!m.link) return { error: 'Нет ссылки' };
    if (this.data.usedIds.length) return { error: 'Ссылка уже использована' };
    if (!m.force && this.allowedIds().length && !this.allowedIds().includes(uid)) {
      return { error: 'Ваш ID уже есть в клубе — вы можете звать друзей' };
    }
    if (!this.allowedIds().includes(uid)) this.data.allowed = [...this.allowedIds(), uid];
    this.data.usedIds = [uid];
    return this.after('claim', uid, { claimed: true });
  }

  // ── логика стола ──────────────────────────────────────────
  seatOf(g, uid) {
    const idx = g.seats.findIndex((s) => s.id === uid);
    return idx;
  }

  isAdmin(uid) {
    const admin = this.adminId();
    if (admin) return admin === String(uid);
    // если ADMIN_ID не задан, админ — первый вошедший
    return !!(this.data.players[0] && this.data.players[0].id === String(uid));
  }

  afterTrickMaybe(g) {
    if (g.phase === 'dealEnd' || g.phase === 'over') this.handleDealEnd(g);
  }

  /** бот в окне комбинаций: решает сразу, люди получают 8 секунд */
  botComboStart(g) {
    if (!g || g.phase !== 'combos') return;
    const botSeat = g.seats.findIndex((seat) => seat.isBot);
    if (botSeat < 0) return;
    // бот объявляет свою комбинацию (если есть и он этого хочет)
    const kind = botCombo(g, botSeat, { brain: { ...DEFAULT_BRAIN, ...this.data.bot.brain } });
    if (kind) declareCombo(g, botSeat, kind);
  }

  handleDealEnd(g) {
    if (!g.dealResult || g.dealResult.trained) return;
    g.dealResult.trained = true;
    const botSeat = g.seats.findIndex((seat) => seat.isBot);
    if (botSeat < 0) return;
    const penalty = g.dealResult.penalties[botSeat];
    const points = g.dealResult.points[botSeat];
    const out = observeDeal(this.data.bot, penalty, points);
    this.data.bot = out.state;
    for (let i = 0; i < g.n - 1; i++) {
      this.data.bot = rememberOpponent(this.data.bot, g.seats[i].id, {
        penalty: g.dealResult.penalties[i],
        points: g.dealResult.points[i],
      });
    }
    if (out.message) logEvent(g, out.message, 'brain');
    const lvl = levelFor(this.data.bot.xp);
    logEvent(
      g,
      `${this.data.bot.name}: ${points} очк. на взятках · штраф ${penalty} · ${lvl.emoji} ${lvl.name}, ${Math.floor(this.data.bot.xp)} XP${out.event ? ' · ' + (out.event.accepted ? 'черта «' + BRAIN_LABELS_FOR_LOG[out.event.key] + '» закреплена' : 'проба откачена') : ''}`,
      'bot'
    );
    g.botStudied = this.botCard();
  }

  botCard() {
    const b = this.data.bot;
    const lvl = levelFor(b.xp);
    return {
      name: b.name,
      xp: Math.floor(b.xp),
      level: lvl.name,
      emoji: lvl.emoji,
      hint: lvl.hint,
      progress: lvl.progress,
      deals: b.deals,
      wins: b.wins,
      zeros: b.zeros,
      streak: b.streak,
      brain: { ...DEFAULT_BRAIN, ...b.brain },
      learned: (b.learned || []).slice(-8).reverse(),
      memory: Object.entries(b.memory || {}).map(([id, m]) => ({
        id, ...m, name: (this.player(id) || {}).name || id,
      })),
    };
  }

  maybeFinishCombos(g) {
    if (g.phase !== 'combos') return;
    const humanReady = g.seats.every((s, i) => s.isBot || g.comboReady[i]);
    if (humanReady) {
      this.finishCombos(g);
      this.save().catch(() => {});
      this.broadcast();
    }
  }

  finishCombos(g) {
    const res = resolveCombos(g);
    if (g.phase === 'dealEnd' || g.phase === 'over') this.handleDealEnd(g);
    this.kickBotTimers();
    return res;
  }

  // ── бот и автоходы ────────────────────────────────────────
  kickBotTimers() {
    const g = this.data.game;
    if (!g) { this.schedule(); return; }
    if (g.phase === 'combos') {
      // окно комбинаций: 8 секунд от начала сдачи
      if (!g.comboDeadline) g.comboDeadline = Date.now() + 8000;
    } else if (g.phase === 'play') {
      const seat = g.turn;
      const isBot = g.seats[seat] && g.seats[seat].isBot;
      const limit = isBot ? 1100 : (this.env.HUMAN_TURN_MS ? Number(this.env.HUMAN_TURN_MS) : 30000);
      // новый дедлайн на каждый ход
      if (!g.moveDeadline || g.moveDeadlineFor !== seat + ':' + g.trickNo + ':' + g.current?.order?.length) {
        g.moveDeadlineFor = seat + ':' + g.trickNo + ':' + (g.current?.order?.length ?? 0);
        g.moveDeadline = Date.now() + limit;
      }
    }
    this.schedule();
  }

  schedule() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const g = this.data.game;
    if (!g) return;
    let at = Infinity;
    if (g.phase === 'combos' && g.comboDeadline) at = Math.min(at, g.comboDeadline);
    if (g.phase === 'play' && g.moveDeadline) at = Math.min(at, g.moveDeadline);
    if (g.phase === 'dealEnd' && g.seats.every((s) => s.isBot)) at = Math.min(at, Date.now() + 1200);
    // авто-продолжение, если все люди «отошли» (давно не было активности)
    if (g.phase === 'dealEnd' && g.dealResult && g.dealResult.acked && g.seats.some((s) => s.isBot))
      at = Math.min(at, Date.now() + 2500);
    if (!isFinite(at)) return;
    const delay = Math.max(60, at - Date.now());
    const self = this;
    this.timer = setTimeout(() => { self.tick().catch(() => {}); }, delay);
    // в Workers таймер может не выжить перезапуск — дублируем через alarm
    try {
      this.state.storage.setAlarm && this.state.storage.setAlarm(Date.now() + delay + 500).catch(() => {});
    } catch {}
  }

  async alarm() {
    await this.load();
    await this.tick();
  }

  async tick() {
    return this.serial(() => this.tickLocked());
  }

  async tickLocked() {
    await this.load();
    const g = this.data.game;
    if (!g) return;
    let changed = false;
    if (g.phase === 'combos' && g.comboDeadline && Date.now() >= g.comboDeadline) {
      this.finishCombos(g);
      changed = true;
    }
    if (g.phase === 'dealEnd' && g.dealResult && g.dealResult.acked) {
      nextDeal(g);
      g.log = [];
      this.botComboStart(g);
      this.kickBotTimers();
      changed = true;
    }
    if (g.phase === 'play' && g.turn != null) {
      const seat = g.turn;
      const isBot = g.seats[seat] && g.seats[seat].isBot;
      const overdue = g.moveDeadline && Date.now() >= g.moveDeadline;
      if (isBot || overdue) {
        this.autoMove(g, seat);
        changed = true;
      }
    }
    if (changed) {
      if (g.phase === 'dealEnd' || g.phase === 'over') this.handleDealEnd(g);
      this.kickBotTimers();
      await this.save();
      this.broadcast();
      if (g.phase === 'dealEnd' && g.seats.every((s) => s.isBot)) this.schedule();
    }
  }

  autoMove(g, seat) {
    const isBot = g.seats[seat].isBot;
    const st = isBot
      ? { brain: { ...DEFAULT_BRAIN, ...this.data.bot.brain } }
      : { brain: { ...DEFAULT_BRAIN, ...this.data.bot.brain } }; // человек опоздал — играем лучшим
    if (isBot && g.phase === 'play') {
      // бот мог не объявить комбинацию (мы уже вне окна)
    }
    const mv = botMove(g, seat, st);
    if (!mv) {
      // совсем край: сбросить первую карту
      const hand = g.hands[seat];
      if (!hand.length) return;
      if (!g.current) lead(g, seat, [cardId(hand[0])]);
      else respond(g, seat, hand.slice(0, mustPlayCount(g, seat)).map(cardId), 'pass');
      return;
    }
    let res;
    if (mv.kind === 'lead') res = lead(g, seat, mv.ids);
    else res = respond(g, seat, mv.ids, mv.kind);
    if (res.error) {
      // fallback: минимальный легальный ход
      const hand = g.hands[seat];
      if (!g.current) {
        const opts = leadOptions(g, seat);
        if (opts.length) lead(g, seat, opts[0]);
        else if (hand.length) lead(g, seat, [cardId(hand[0])]);
      } else {
        const need = mustPlayCount(g, seat);
        // попробуем всё побить
        const beats = beatOptions(g, seat);
        if (beats.length) respond(g, seat, beats[0], 'beat');
        else respond(g, seat, hand.slice(0, need).map(cardId), 'pass');
      }
    }
  }

  // ── Сборка кадра ──────────────────────────────────────────
  frame(viewerId) {
    const g = this.data.game;
    const viewerSeat = g ? this.seatOf(g, viewerId) : -1;
    const botIndex = g ? g.seats.findIndex((seat) => seat.isBot) : -1;
    const botSeat = botIndex >= 0 ? botIndex : null;
    const players = this.data.players.filter((p) => this.checkAccess(p.id).ok).map((p) => ({
      id: p.id, name: p.name, photo: p.photo, online: this.isOnline(p.id),
    }));
    return {
      v: this.data.version,
      me: viewerId,
      isAdmin: this.isAdmin(viewerId),
      players,
      allowedCount: this.allowedIds().length,
      options: this.data.options,
      bot: this.botCard(),
      allowed: this.isAdmin(viewerId) ? this.allowedIds() : undefined,
      inviteUsed: (this.data.usedIds || []).length > 0,
      mine: this.allowedIds().includes(String(viewerId)),
      game: g
        ? {
            ...publicGame(g, viewerSeat),
            mySeat: viewerSeat,
            botSeat,
            hostId: g.hostId,
            botName: g.botName || this.data.bot.name,
            moveDeadline: g.moveDeadline || 0,
            comboDeadline: g.comboDeadline || 0,
            seats: g.seats.map((s, i) => ({
              id: s.id, name: s.name, isBot: s.isBot, photo: s.photo || '',
              online: s.isBot || this.isOnline(s.id),
            })),
            dealResult: g.dealResult,
          }
        : null,
      serverTime: Date.now(),
    };
  }

  after(action, uid, extra = {}) {
    this.data.version = (this.data.version || 0) + 1;
    this.save().catch(() => {});
    this.broadcast();
    this.schedule();
    return { frame: this.frame(uid), action, ...extra };
  }

  broadcast() {
    // Каждому зрителю уходит свой кадр (руки приватные), версия — триггер.
    const msg = { v: this.data.version, state: 'changed' };
    const payload = encoder.encode(`data: ${JSON.stringify(msg)}\n\n`);
    for (const s of this.streams) {
      if (!this.checkAccess(s.uid).ok || Date.now() >= s.expires) {
        clearInterval(s.ping);
        try { s.ctrl.close(); } catch {}
        this.streams.delete(s);
        continue;
      }
      try { s.ctrl.enqueue(payload); } catch { clearInterval(s.ping); this.streams.delete(s); }
    }
  }

  async handleFrame(url) {
    const uid = url.searchParams.get('uid') || '';
    this.data.lastSeen[uid] = Date.now();
    return new Response(JSON.stringify({ ok: true, frame: this.frame(uid) }), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  async handleStream(request) {
    const url = new URL(request.url);
    const uid = url.searchParams.get('uid') || '';
    const expires = Number(request.headers.get('x-club-session-expires')) * 1000;
    this.data.lastSeen[uid] = Date.now();
    this.save().catch(() => {});
    const self = this;
    let entry;
    const stream = new ReadableStream({
      start: (c) => {
        entry = { ctrl: c, ping: null, uid, expires };
        self.streams.add(entry);
        c.enqueue(encoder.encode('retry: 2500\n\n'));
        c.enqueue(encoder.encode(`data: ${JSON.stringify({ init: true, frame: self.frame(uid) })}\n\n`));
        entry.ping = setInterval(() => {
          try {
            if (!self.checkAccess(uid).ok || Date.now() >= expires) {
              clearInterval(entry.ping); self.streams.delete(entry); c.close(); return;
            }
            c.enqueue(encoder.encode(`data: ${JSON.stringify({ ping: Date.now(), frame: self.frame(uid) })}\n\n`));
            self.data.lastSeen[uid] = Date.now();
          } catch {
            clearInterval(entry.ping);
            self.streams.delete(entry);
          }
        }, 15000);
        request.signal && request.signal.addEventListener('abort', () => {
          clearInterval(entry.ping);
          self.streams.delete(entry);
        });
      },
      cancel: () => {
        if (entry) {
          clearInterval(entry.ping);
          self.streams.delete(entry);
        }
      },
    });
    return new Response(stream, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      },
    });
  }
}

const encoder = new TextEncoder();

function normIds(cards) {
  if (!Array.isArray(cards)) return [];
  return cards.map(String).filter((id) => /^[SHDC](6|7|8|9|10|J|Q|K|A)$/.test(id));
}

function cleanName(name) {
  return String(name || '').replace(/[<>&\n\r\t]/g, ' ').trim().slice(0, 24);
}

function logEvent(g, text, kind = 'info') {
  if (!g) return;
  if (!g.log) g.log = [];
  g.log.push({ t: Date.now(), text, kind });
  if (g.log.length > 140) g.log.splice(0, g.log.length - 140);
}
