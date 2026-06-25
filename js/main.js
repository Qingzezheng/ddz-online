// 入口：协调 UI、网络、游戏状态机
import { Net, randomRoomId } from './peer.js?v=5';
import { MSG } from './protocol.js?v=5';
import { GameHost } from './game.js?v=5';
import { identify, beats, hint, kindLabel } from './rules.js?v=5';
import { sortHand, rank } from './cards.js?v=5';
import { renderCards, renderPass, cardEl } from './ui/table.js?v=5';
import { renderPlayerList, appendChat } from './ui/lobby.js?v=5';
import { XqHost } from './xq/game.js?v=5';
import { initBoard as xqInitBoard, setBoard as xqSetBoard, setOnMove as xqSetOnMove } from './xq/ui.js?v=5';
import { RED, BLACK } from './xq/rules.js?v=5';

console.log('[ddz] main.js v4 loaded');

// ============ DOM 引用 ============
const $ = id => document.getElementById(id);
const views = {
  lobby: $('lobby'),
  waiting: $('waiting'),
  table: $('table'),
  'xq-table': $('xq-table'),
};
function showView(name) {
  for (const k of Object.keys(views)) views[k].classList.toggle('active', k === name);
}

// 游戏配置
const GAME_INFO = {
  ddz:  { name: '斗地主', minPlayers: 3, maxPlayers: 3 },
  xq:   { name: '中国象棋', minPlayers: 2, maxPlayers: 2 },
};

// ============ 全局状态 ============
let net = null;
let host = null;            // 房主才有 host 实例（GameHost 或 XqHost）
let isHost = false;
let mySeat = -1;
let myName = '';
let players = [];           // [{id, name, seat, ready}]
let myHand = [];
let selected = new Set();   // 选中的牌 id
let curMustFollow = null;
let curTurnSeat = -1;
let timerInterval = null;
let timerLeft = 0;
let currentGame = 'ddz';    // 'ddz' 或 'xq'
let xqMySide = null;        // 'R' 或 'B'

// ============ 工具 ============
function toast(text, ms = 2000) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

function setNetStatus(online, text) {
  $('net-status').className = 'dot ' + (online ? 'online' : 'offline');
  $('net-text').textContent = text;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

function nameBySeat(seat) {
  const p = players.find(x => x.seat === seat);
  return p ? p.name : `座位${seat+1}`;
}

// 把座位号映射到桌面位置（自己=me, 左上=tl, 右上=tr）
// 顺时针下家：seat+1 mod 3 在 tr，seat+2 mod 3 在 tl
function seatToPos(seat) {
  if (seat === mySeat) return 'me';
  if (seat === (mySeat + 1) % 3) return 'tr';
  return 'tl';
}

// ============ 大厅事件 ============
// 游戏切换按钮
document.querySelectorAll('.game-opt').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.game-opt').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentGame = btn.dataset.game;
  });
});

$('create-btn').addEventListener('click', async () => {
  const name = $('name-input').value.trim() || '玩家';
  myName = name;
  isHost = true;
  const roomId = randomRoomId();
  await setupNet({ host: true, roomId });
  // 房主把自己放进 players 表
  mySeat = 0;
  players = [{ id: 'self', name, seat: 0, ready: false }];
  if (currentGame === 'ddz') {
    host = new GameHost(net, players, broadcastToAll, sendToConn, sendToSelf);
  } else {
    host = new XqHost(players, broadcastToAll, (seat, msg) => sendToSeatHelper(seat, msg));
  }
  enterWaiting(roomId);
});

$('join-btn').addEventListener('click', async () => {
  const name = $('name-input').value.trim() || '玩家';
  const roomId = $('room-input').value.trim().toUpperCase();
  if (!roomId) { toast('请输入房间号'); return; }
  myName = name;
  isHost = false;
  try {
    await setupNet({ host: false, roomId });
  } catch (e) {
    $('lobby-hint').textContent = '连接失败: ' + (e.message || e);
    return;
  }
  net.send({ type: MSG.HELLO, name });
  enterWaiting(roomId);
});

// URL ?room=XXX&game=xq 自动填入
const urlParams = new URLSearchParams(window.location.search);
const urlRoom = urlParams.get('room');
const urlGame = urlParams.get('game');
if (urlGame === 'xq' || urlGame === 'ddz') {
  currentGame = urlGame;
  document.querySelectorAll('.game-opt').forEach(b => b.classList.toggle('active', b.dataset.game === urlGame));
}
if (urlRoom) {
  $('room-input').value = urlRoom.toUpperCase();
  $('lobby-hint').textContent = `已检测到房间号 ${urlRoom.toUpperCase()}，填好昵称后点击「加入房间」`;
}

// ============ 等待室 ============
function enterWaiting(roomId) {
  showView('waiting');
  $('room-id-display').textContent = roomId;
  const info = GAME_INFO[currentGame];
  $('waiting-hint').textContent = `游戏：${info.name}。把链接发给朋友，凑齐 ${info.minPlayers} 人即可开始。`;
}

$('copy-link').addEventListener('click', async () => {
  const roomId = $('room-id-display').textContent;
  const url = `${location.origin}${location.pathname}?room=${roomId}&game=${currentGame}`;
  try {
    await navigator.clipboard.writeText(url);
    toast('邀请链接已复制');
  } catch (e) {
    prompt('复制以下链接发给朋友:', url);
  }
});

$('ready-btn').addEventListener('click', () => {
  // 切换 ready
  const me = players.find(p => p.seat === mySeat);
  if (!me) return;
  const newReady = !me.ready;
  me.ready = newReady;
  if (isHost) {
    // 直接更新并广播
    console.log('[ddz][me=host] toggle ready ->', newReady);
    broadcastRoster();
    maybeStartGame();
  } else {
    console.log('[ddz][me=client] send READY', newReady);
    net.send({ type: MSG.READY, ready: newReady });
  }
  $('ready-btn').textContent = newReady ? '取消准备' : '我准备好了';
});

// 大厅聊天
$('lobby-chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('lobby-chat-text');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  sendChat(text);
});
$('game-chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('game-chat-text');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  sendChat(text);
});

function sendChat(text) {
  const msg = { type: MSG.CHAT, seat: mySeat, name: myName, text };
  console.log('[ddz] sendChat (isHost=' + isHost + '):', text);
  if (isHost) {
    broadcastToAll(msg);
    handleChat(msg);
  } else {
    net.send(msg);
    handleChat(msg); // 本地立刻显示
  }
}

function handleChat(msg) {
  appendChat($('lobby-chat-log'), msg.name, msg.text);
  appendChat($('game-chat-log'), msg.name, msg.text);
  if ($('xq-chat-log')) appendChat($('xq-chat-log'), msg.name, msg.text);
}

// ============ 网络层封装 ============
async function setupNet({ host: asHost, roomId }) {
  net = new Net();
  net.on('error', (err) => {
    console.error('net error', err);
    const m = err?.type === 'unavailable-id'
      ? '房间号被占用，请重新创建'
      : (err?.message || String(err));
    setNetStatus(false, '错误: ' + m);
    $('lobby-hint').textContent = m;
    toast(m, 3000);
  });
  net.on('close', () => {
    setNetStatus(false, '已断开');
    toast('与房间断开了连接', 3000);
  });
  net.on('open', () => {
    setNetStatus(true, asHost ? '房主在线' : '已连接');
  });

  if (asHost) {
    net.on('peer-join', ({ connId }) => onPeerJoin(connId));
    net.on('peer-leave', ({ connId }) => onPeerLeave(connId));
    net.on('message', ({ from, data }) => hostHandle(from, data));
    await net.host(roomId);
  } else {
    net.on('message', ({ data }) => clientHandle(data));
    await net.join(roomId);
  }
}

// ============ 房主：网络回调 ============
function onPeerJoin(connId) {
  const max = GAME_INFO[currentGame].maxPlayers;
  console.log('[ddz][host] peer-join', connId, 'current players:', players.length, 'max:', max);
  if (players.length >= max) {
    // 房间已满，告知并断开
    sendToConn(connId, { type: MSG.ERROR, text: '房间已满' });
    setTimeout(() => {
      try { net.conns.get(connId)?.close(); } catch (e) {}
    }, 100);
    return;
  }
  // 暂留座位，等 HELLO 来名字
}

function onPeerLeave(connId) {
  console.log('[ddz][host] peer-leave', connId);
  const p = players.find(x => x.id === connId);
  if (p) {
    appendChat($('lobby-chat-log'), '系统', `${p.name} 离开了`, true);
    appendChat($('game-chat-log'), '系统', `${p.name} 离开了`, true);
    players = players.filter(x => x.id !== connId);
    // 重新分配座位（保留 self 在 seat 0）
    let nextSeat = 1;
    for (const pp of players) {
      if (pp.id !== 'self') pp.seat = nextSeat++;
      pp.ready = false;
    }
    if (host) host.players = players;
    broadcastRoster();
    // 游戏中如果有人退出，简单处理：回到等待
    if (host && host.phase !== 'WAITING') {
      host.phase = 'WAITING';
      showView('waiting');
      toast('有玩家退出，游戏中断', 3000);
    }
  }
}

function hostHandle(from, data) {
  const p = players.find(x => x.id === from);
  console.log('[ddz][host] recv from', from, 'matched player:', p?.name || '(none)', 'data:', data);
  if (!p && data.type !== MSG.HELLO) {
    console.warn('[ddz][host] no player found for connId', from, 'players:', players.map(x => ({id:x.id, name:x.name, seat:x.seat})));
  }
  switch (data.type) {
    case MSG.HELLO: {
      const max = GAME_INFO[currentGame].maxPlayers;
      if (players.length >= max) return;
      // 找空座位
      const usedSeats = new Set(players.map(x => x.seat));
      let seat = 1;
      while (usedSeats.has(seat)) seat++;
      players.push({ id: from, name: data.name || '玩家', seat, ready: false });
      if (host) host.players = players;
      // 给新加入者发欢迎，告诉他自己的座位 + 当前游戏类型
      sendToConn(from, {
        type: MSG.WELCOME,
        selfSeat: seat,
        game: currentGame,
        players: players.map(p => ({name:p.name, seat:p.seat, ready:p.ready})),
      });
      broadcastRoster();
      appendChat($('lobby-chat-log'), '系统', `${data.name} 加入了 (座位 ${seat+1})`, true);
      break;
    }
    case MSG.READY: {
      if (!p) return;
      p.ready = !!data.ready;
      broadcastRoster();
      maybeStartGame();
      break;
    }
    case MSG.BID: {
      if (!p || !host) return;
      host.onBid(p.seat, data.score);
      break;
    }
    case MSG.PLAY: {
      if (!p || !host) return;
      host.onPlay(p.seat, data.cards);
      break;
    }
    case MSG.PASS: {
      if (!p || !host) return;
      host.onPass(p.seat);
      break;
    }
    case MSG.CHAT: {
      if (!p) return;
      const msg = { type: MSG.CHAT, seat: p.seat, name: p.name, text: data.text };
      broadcastToAll(msg);
      handleChat(msg);
      break;
    }
    case MSG.XQ_MOVE: {
      if (!p || !host) return;
      host.onMove?.(p.seat, data.fx, data.fy, data.tx, data.ty);
      break;
    }
    case MSG.XQ_RESIGN: {
      if (!p || !host) return;
      host.onResign?.(p.seat);
      break;
    }
  }
}

function broadcastRoster() {
  const roster = players.map(p => ({ name: p.name, seat: p.seat, ready: p.ready }));
  // 客户端：让他们各自收到 roster
  broadcastToAll({ type: MSG.ROSTER, players: roster });
  // 房主自己本地刷新
  renderPlayerList($('player-list'), players, mySeat);
  const me = players.find(p => p.seat === mySeat);
  if (me) $('ready-btn').textContent = me.ready ? '取消准备' : '我准备好了';
}

function maybeStartGame() {
  if (!host) return;
  const need = GAME_INFO[currentGame].minPlayers;
  if (players.length !== need) return;
  if (!players.every(p => p.ready)) return;
  // 全 ready，开局
  appendChat($('lobby-chat-log'), '系统', '所有人已就绪，开始游戏', true);
  setTimeout(() => host.start(), 500);
}

// 广播：发给所有客户端 + 自己也处理
function broadcastToAll(msg) {
  // 客户端
  net.broadcast(msg);
  // 自己（房主）也要走一遍 clientHandle 逻辑
  // 注意：__toSelf 标记防止重复处理（暂未用到）
  setTimeout(() => clientHandle(msg), 0);
}

function sendToConn(connId, msg) {
  net.sendTo(connId, msg);
}

// 房主"私发给自己"——直接走本地的 clientHandle，不上网
function sendToSelf(msg) {
  setTimeout(() => clientHandle(msg), 0);
}

// 房主：按座位号发消息给指定玩家（XqHost 用）
function sendToSeatHelper(seat, msg) {
  const p = players.find(x => x.seat === seat);
  if (!p) return;
  if (p.id === 'self') sendToSelf(msg);
  else sendToConn(p.id, msg);
}

// ============ 客户端：收到消息 ============
function clientHandle(data) {
  console.log('[ddz][client] recv:', data.type, data);
  switch (data.type) {
    case MSG.WELCOME: {
      mySeat = data.selfSeat;
      if (data.game) {
        currentGame = data.game;
        // 同步大厅 UI 与等待室
        document.querySelectorAll('.game-opt').forEach(b => b.classList.toggle('active', b.dataset.game === currentGame));
        const info = GAME_INFO[currentGame];
        $('waiting-hint').textContent = `游戏：${info.name}。等待 ${info.minPlayers} 人凑齐。`;
      }
      players = data.players.map(p => ({ id: null, name: p.name, seat: p.seat, ready: p.ready }));
      renderPlayerList($('player-list'), players, mySeat);
      break;
    }
    case MSG.ROSTER: {
      // 房主端：自己维护着权威 players（含 connId），不要被广播覆盖，只刷新 UI
      // 客户端：用收到的列表重建（id 不需要，仅展示用）
      if (!isHost) {
        players = data.players.map(p => ({ id: null, name: p.name, seat: p.seat, ready: p.ready }));
      } else {
        // 仅同步 ready 状态（理论上房主已经先改过，这里幂等）
        for (const incoming of data.players) {
          const local = players.find(x => x.seat === incoming.seat);
          if (local) local.ready = incoming.ready;
        }
      }
      renderPlayerList($('player-list'), players, mySeat);
      const me = players.find(p => p.seat === mySeat);
      if (me) $('ready-btn').textContent = me.ready ? '取消准备' : '我准备好了';
      break;
    }
    case MSG.START: {
      enterTable();
      $('phase-text').textContent = '发牌中...';
      // 清场
      for (const id of ['played-tl', 'played-tr', 'played-me']) $(id).innerHTML = '';
      $('bottom-cards').innerHTML = '';
      $('multiplier').textContent = '1';
      stopTimer();
      // 清座位 badge
      for (const id of ['seat-tl', 'seat-tr', 'seat-me']) {
        const el = $(id);
        const b = el.querySelector('.badge');
        if (b) b.textContent = '';
      }
      updateSeatNames();
      break;
    }
    case MSG.DEAL: {
      myHand = sortHand(data.hand);
      selected.clear();
      renderMyHand();
      updateSeatCounts([17, 17, 17]);
      break;
    }
    case MSG.BID_TURN: {
      curTurnSeat = data.seat;
      const max = data.currentMax || 0;
      $('phase-text').textContent = `叫地主 - 轮到 ${nameBySeat(data.seat)}`;
      updateActiveSeat();
      startTimer(20);
      // 显示叫分按钮（仅自己回合）
      const myTurn = data.seat === mySeat;
      ['bid-0','bid-1','bid-2','bid-3'].forEach((id, i) => {
        const btn = $(id);
        btn.style.display = myTurn ? '' : 'none';
        btn.disabled = i !== 0 && i <= max; // 必须高于当前最高
      });
      ['pass-btn','play-btn','hint-btn'].forEach(id => $(id).style.display = 'none');
      break;
    }
    case MSG.BID_RESULT: {
      stopTimer();
      const txt = data.score === 0 ? '不叫' : `叫 ${data.score} 分`;
      toast(`${nameBySeat(data.seat)}: ${txt}`, 1500);
      // 在该座位显示叫分气泡
      const pos = seatToPos(data.seat);
      const playedEl = $(`played-${pos}`);
      playedEl.innerHTML = `<div class="pass">${txt}</div>`;
      break;
    }
    case MSG.LANDLORD: {
      stopTimer();
      // 显示底牌
      const bc = $('bottom-cards');
      bc.innerHTML = '';
      for (const c of data.bottom) bc.appendChild(cardEl(c, { mini: true }));
      // 地主 badge
      for (const id of ['seat-tl', 'seat-tr', 'seat-me']) {
        $(id).querySelector('.badge').textContent = '';
      }
      const lpos = seatToPos(data.seat);
      $(`seat-${lpos}`).querySelector('.badge').textContent = '地主';
      $('multiplier').textContent = String(data.scoreBid);
      // 如果地主是我，更新手牌（已收到第二次 DEAL）
      // 清掉之前的叫分气泡
      for (const id of ['played-tl', 'played-tr', 'played-me']) $(id).innerHTML = '';
      $('phase-text').textContent = `${nameBySeat(data.seat)} 当地主`;
      break;
    }
    case MSG.PLAY_TURN: {
      curTurnSeat = data.seat;
      curMustFollow = data.mustFollow;
      updateActiveSeat();
      const txt = curMustFollow
        ? `跟牌 - 上一手 ${kindLabel(curMustFollow)} - 轮到 ${nameBySeat(data.seat)}`
        : `自由出 - 轮到 ${nameBySeat(data.seat)}`;
      $('phase-text').textContent = txt;
      const myTurn = data.seat === mySeat;
      ['bid-0','bid-1','bid-2','bid-3'].forEach(id => $(id).style.display = 'none');
      $('pass-btn').style.display = myTurn && curMustFollow ? '' : 'none';
      $('play-btn').style.display = myTurn ? '' : 'none';
      $('hint-btn').style.display = myTurn ? '' : 'none';
      startTimer(25);
      // 自己回合时清空上家显示中的"不要"提示等
      break;
    }
    case MSG.PLAYED: {
      stopTimer();
      const pos = seatToPos(data.seat);
      const playedEl = $(`played-${pos}`);
      renderCards(playedEl, data.cards, { mini: true });
      // 扣自己的牌
      if (data.seat === mySeat) {
        for (const c of data.cards) {
          const idx = myHand.indexOf(c);
          if (idx >= 0) myHand.splice(idx, 1);
        }
        selected.clear();
        renderMyHand();
      }
      // 更新各家牌数
      updateSeatCountAfterPlay(data.seat, data.cards.length);
      // 炸弹动效
      if (data.meld && (data.meld.kind === 'BOMB' || data.meld.kind === 'ROCKET')) {
        const cur = parseInt($('multiplier').textContent) || 1;
        $('multiplier').textContent = String(cur * 2);
        toast(`💥 ${kindLabel(data.meld)}！倍数翻倍`, 1800);
      }
      break;
    }
    case MSG.PASSED: {
      stopTimer();
      const pos = seatToPos(data.seat);
      renderPass($(`played-${pos}`));
      break;
    }
    case MSG.REDEAL: {
      toast('三人都没叫，重新发牌', 2500);
      break;
    }
    case MSG.RESULT: {
      stopTimer();
      const winner = data.winnerSide === 'landlord' ? '地主胜' : '农民胜';
      let lines = [`🏆 ${winner}！倍数 x${data.multiplier}` + (data.spring ? '（春天 x2）' : '')];
      lines.push(`本局分数:`);
      for (let s = 0; s < 3; s++) {
        const sign = data.scores[s] >= 0 ? '+' : '';
        lines.push(`  ${nameBySeat(s)} ${sign}${data.scores[s]}（累计 ${data.totalScore[s]}）`);
      }
      $('phase-text').textContent = winner;
      alert(lines.join('\n') + '\n\n点击确定回到等待室');
      // 亮其他人手牌（如果还有）— 简单做：toast 列出
      // 回到等待室
      players.forEach(p => p.ready = false);
      if (host) host.players = players;
      showView('waiting');
      renderPlayerList($('player-list'), players, mySeat);
      $('ready-btn').textContent = '我准备好了';
      break;
    }
    case MSG.CHAT: {
      handleChat(data);
      break;
    }
    case MSG.ERROR: {
      toast('错误: ' + data.text, 2500);
      break;
    }
    case MSG.XQ_START: {
      enterXqTable();
      xqMySide = data.sideOfSeat[mySeat];
      const turn = data.turnSide;
      xqSetBoard(data.board, xqMySide, turn);
      updateXqStatus(turn, false);
      appendChat($('xq-chat-log'), '系统', `你执 ${xqMySide === RED ? '红' : '黑'}，${turn === RED ? '红' : '黑'}方先手`, true);
      break;
    }
    case MSG.XQ_MOVE: {
      xqSetBoard(data.board, xqMySide, data.turnSide, {
        lastMove: { fx: data.fx, fy: data.fy, tx: data.tx, ty: data.ty },
        inCheckSide: data.inCheck ? data.turnSide : null,
      });
      updateXqStatus(data.turnSide, data.inCheck);
      if (data.captured) {
        const name = (data.capturedPiece && data.capturedPiece[1]) || '?';
        appendChat($('xq-chat-log'), '系统', `${nameBySeat(data.seat)} 吃子`, true);
      }
      if (data.inCheck) {
        toast('将军！', 1500);
      }
      break;
    }
    case MSG.XQ_RESULT: {
      const myWin = data.winnerSide === xqMySide;
      const winText = data.winnerSide === RED ? '红方胜' : '黑方胜';
      const reason = data.reason === 'resign' ? '（对方认输）' : '';
      $('xq-status').textContent = `${winText} ${reason}`;
      alert(`${myWin ? '🎉 你赢了！' : '😢 你输了'} ${reason}\n\n点击确定回到等待室`);
      players.forEach(p => p.ready = false);
      if (host) host.players = players;
      showView('waiting');
      renderPlayerList($('player-list'), players, mySeat);
      $('ready-btn').textContent = '我准备好了';
      break;
    }
  }
}

// ============ 象棋视图 ============
let xqInited = false;
function enterXqTable() {
  showView('xq-table');
  if (!xqInited) {
    xqInitBoard($('xq-canvas'));
    xqSetOnMove((fx, fy, tx, ty) => {
      if (isHost) host?.onMove?.(mySeat, fx, fy, tx, ty);
      else net.send({ type: MSG.XQ_MOVE, fx, fy, tx, ty });
    });
    $('xq-resign').addEventListener('click', () => {
      if (!confirm('确定要认输吗？')) return;
      if (isHost) host?.onResign?.(mySeat);
      else net.send({ type: MSG.XQ_RESIGN });
    });
    $('xq-back').addEventListener('click', () => {
      if (!confirm('确定要返回大厅吗？正在进行的对局会丢失')) return;
      location.reload();
    });
    $('xq-chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const text = $('xq-chat-text').value.trim();
      if (!text) return;
      $('xq-chat-text').value = '';
      sendChat(text);
    });
    // 手机端：点击聊天 header 展开/收起
    $('xq-side-toggle').addEventListener('click', () => {
      $('xq-side').classList.toggle('open');
    });
    xqInited = true;
  }
  // 进入棋盘后触发一次 resize（手机端首次显示时容器宽高才确定）
  setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
}

function updateXqStatus(turnSide, inCheck) {
  const me = (turnSide === xqMySide);
  const sideText = turnSide === RED ? '红方' : '黑方';
  const checkText = inCheck ? '<span class="check"> · 将军！</span>' : '';
  $('xq-status').innerHTML = `轮到 ${sideText}${me ? '（你）' : '（对手）'}${checkText}`;
}

// ============ 进入牌桌 ============
function enterTable() {
  showView('table');
  updateSeatNames();
}

function updateSeatNames() {
  for (const id of ['seat-tl', 'seat-tr', 'seat-me']) {
    $(id).querySelector('.name').textContent = '';
  }
  for (const p of players) {
    const pos = seatToPos(p.seat);
    $(`seat-${pos}`).querySelector('.name').textContent = p.name + (p.seat === mySeat ? ' (你)' : '');
  }
}

function updateSeatCounts(counts) {
  for (let s = 0; s < 3; s++) {
    const pos = seatToPos(s);
    if (pos === 'me') continue;
    $(`seat-${pos}`).querySelector('.count').textContent = counts[s];
  }
}

function updateSeatCountAfterPlay(seat, played) {
  const pos = seatToPos(seat);
  if (pos === 'me') return;
  const el = $(`seat-${pos}`).querySelector('.count');
  const cur = parseInt(el.textContent) || 0;
  el.textContent = Math.max(0, cur - played);
}

function updateActiveSeat() {
  for (const id of ['seat-tl', 'seat-tr', 'seat-me']) {
    $(id).style.boxShadow = '';
  }
  const pos = seatToPos(curTurnSeat);
  $(`seat-${pos}`).style.boxShadow = '0 0 0 3px var(--gold)';
}

// ============ 手牌渲染与交互 ============
function renderMyHand() {
  const container = $('my-hand');
  container.innerHTML = '';
  for (const c of myHand) {
    const el = cardEl(c);
    if (selected.has(c)) el.classList.add('selected');
    el.addEventListener('click', () => {
      if (selected.has(c)) selected.delete(c);
      else selected.add(c);
      renderMyHand();
    });
    container.appendChild(el);
  }
}

// 叫分按钮
[0,1,2,3].forEach(score => {
  $(`bid-${score}`).addEventListener('click', () => {
    if (isHost) {
      host?.onBid(mySeat, score);
    } else {
      net.send({ type: MSG.BID, score });
    }
  });
});

// 出牌
$('play-btn').addEventListener('click', () => {
  const cards = [...selected];
  if (cards.length === 0) { toast('请选择要出的牌'); return; }
  const meld = identify(cards);
  if (!meld) { toast('不是合法牌型'); return; }
  if (curMustFollow && !beats(curMustFollow, meld)) {
    toast(`压不过上一手 ${kindLabel(curMustFollow)}`);
    return;
  }
  if (isHost) host?.onPlay(mySeat, cards);
  else net.send({ type: MSG.PLAY, cards });
});

// 不要
$('pass-btn').addEventListener('click', () => {
  if (isHost) host?.onPass(mySeat);
  else net.send({ type: MSG.PASS });
});

// 提示
$('hint-btn').addEventListener('click', () => {
  const h = hint(myHand, curMustFollow);
  if (!h) { toast('没有能出的牌'); return; }
  selected.clear();
  for (const c of h) selected.add(c);
  renderMyHand();
});

// ============ 计时 ============
function startTimer(seconds) {
  stopTimer();
  timerLeft = seconds;
  $('timer').textContent = String(timerLeft);
  timerInterval = setInterval(() => {
    timerLeft--;
    $('timer').textContent = String(Math.max(0, timerLeft));
    if (timerLeft <= 0) {
      stopTimer();
      // 客户端不强制操作，房主超时不处理（简化）
    }
  }, 1000);
}
function stopTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
  $('timer').textContent = '--';
}

// 窗口关闭提示
window.addEventListener('beforeunload', (e) => {
  if (net) {
    e.preventDefault();
    e.returnValue = '确定要离开吗？';
  }
});
