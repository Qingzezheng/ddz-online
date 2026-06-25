// 游戏状态机（房主侧权威）
//
// 座位 0,1,2 三人，0=房主自己，1/2 是先后加入的客户端
// 出牌顺序：地主→地主下家(逆时针：seat+1 mod 3)
//
// 阶段：
//   WAITING   等所有人 ready
//   BIDDING   叫地主
//   PLAYING   出牌
//   SETTLE    结算（短暂状态，随后回 WAITING）

import { MSG } from './protocol.js?v=3';
import { buildDeck, shuffle, sortHand, rank, removeCards } from './cards.js?v=3';
import { identify, beats, KIND } from './rules.js?v=3';

const BASE_SCORE = 1;

export class GameHost {
  constructor(net, players, sendBroadcast, sendTo, sendToSelf) {
    // players: [{id, name, seat}]  id 为 connId；seat 0 是房主自己（id='self'）
    this.net = net;
    this.players = players;
    this.bcast = sendBroadcast;
    this.sendTo = sendTo;
    this.sendToSelf = sendToSelf;
    this.phase = 'WAITING';
    this.hands = [[], [], []];      // 每人手牌
    this.bottom = [];                // 底牌
    this.landlordSeat = -1;
    this.scoreBid = 0;               // 叫分（1/2/3）
    this.bombs = 0;                  // 本局炸弹数（含王炸）
    this.spring = false;
    this.antiSpring = false;
    this.farmerPlayedOnce = [false, false, false]; // 农民是否出过牌（春天判定）
    this.landlordPlayedOnce = false;
    this.currentSeat = 0;
    this.lastMeld = null;            // 当前压制牌型 (主出后两人 pass 则清空)
    this.lastPlayerSeat = -1;        // 出 lastMeld 的人
    this.bidSeq = [];                // 叫分顺序
    this.bidPtr = 0;
    this.bidStartSeat = 0;
    this.totalScore = [0, 0, 0];     // 累计分数（多局）
  }

  _send(seatOrId, msg) {
    // 把消息发给指定座位的玩家（私发，不广播）
    const player = this.players.find(p => p.seat === seatOrId);
    if (!player) return;
    if (player.id === 'self') {
      this.sendToSelf(msg);
    } else {
      this.sendTo(player.id, msg);
    }
  }

  start() {
    if (this.phase !== 'WAITING') return;
    if (this.players.length !== 3) return;
    this.phase = 'BIDDING';
    this.bombs = 0;
    this.spring = false;
    this.antiSpring = false;
    this.farmerPlayedOnce = [false, false, false];
    this.landlordPlayedOnce = false;
    this.lastMeld = null;
    this.lastPlayerSeat = -1;
    this.scoreBid = 0;

    // 洗牌发牌
    const deck = shuffle(buildDeck());
    this.hands = [[], [], []];
    for (let i = 0; i < 51; i++) {
      this.hands[i % 3].push(deck[i]);
    }
    this.bottom = deck.slice(51);
    for (let s = 0; s < 3; s++) this.hands[s] = sortHand(this.hands[s]);

    // 私发手牌
    this.bcast({ type: MSG.START });
    for (let s = 0; s < 3; s++) {
      this._send(s, { type: MSG.DEAL, hand: this.hands[s] });
    }

    // 随机首叫
    this.bidStartSeat = Math.floor(Math.random() * 3);
    this.bidSeq = [];
    this.bidPtr = 0;
    this._nextBidder();
  }

  _nextBidder() {
    if (this.bidSeq.length === 3) {
      // 三人都叫完了
      this._finalizeBid();
      return;
    }
    const seat = (this.bidStartSeat + this.bidSeq.length) % 3;
    this.currentSeat = seat;
    this.bcast({ type: MSG.BID_TURN, seat, currentMax: this._maxBid() });
  }

  _maxBid() {
    let m = 0;
    for (const b of this.bidSeq) if (b.score > m) m = b.score;
    return m;
  }

  onBid(seat, score) {
    if (this.phase !== 'BIDDING') return;
    if (seat !== this.currentSeat) return;
    score = parseInt(score) || 0;
    if (score < 0 || score > 3) return;
    if (score !== 0 && score <= this._maxBid()) return; // 必须高于当前
    this.bidSeq.push({ seat, score });
    this.bcast({ type: MSG.BID_RESULT, seat, score });
    if (score === 3) {
      this._finalizeBid();
    } else {
      this._nextBidder();
    }
  }

  _finalizeBid() {
    // 找最高叫分者
    let winner = null;
    for (const b of this.bidSeq) {
      if (!winner || b.score > winner.score) winner = b;
    }
    if (!winner || winner.score === 0) {
      // 全不叫，重发
      this.bcast({ type: MSG.REDEAL });
      setTimeout(() => this.start(), 800);
      return;
    }
    this.landlordSeat = winner.seat;
    this.scoreBid = winner.score;
    // 底牌归地主
    this.hands[this.landlordSeat] = sortHand([...this.hands[this.landlordSeat], ...this.bottom]);
    this._send(this.landlordSeat, { type: MSG.DEAL, hand: this.hands[this.landlordSeat] });
    this.bcast({
      type: MSG.LANDLORD,
      seat: this.landlordSeat,
      bottom: this.bottom,
      scoreBid: this.scoreBid,
    });
    this.phase = 'PLAYING';
    this.currentSeat = this.landlordSeat;
    this.lastMeld = null;
    this.lastPlayerSeat = -1;
    this.bcast({ type: MSG.PLAY_TURN, seat: this.currentSeat, mustFollow: null });
  }

  onPlay(seat, cards) {
    if (this.phase !== 'PLAYING') return;
    if (seat !== this.currentSeat) return;
    if (!Array.isArray(cards) || cards.length === 0) return;
    // 校验都是该玩家的牌
    const hand = this.hands[seat];
    const valid = cards.every(c => hand.includes(c));
    if (!valid) { this._sendError(seat, '你没有这些牌'); return; }
    // 识别牌型
    const meld = identify(cards);
    if (!meld) { this._sendError(seat, '不是合法牌型'); return; }
    // 跟牌：必须压过上一手
    const mustFollow = this._mustFollow();
    if (mustFollow && !beats(mustFollow, meld)) {
      this._sendError(seat, '不能压过上一手');
      return;
    }
    // 通过，扣牌
    this.hands[seat] = removeCards(this.hands[seat], cards);
    // 春天判定
    if (seat === this.landlordSeat) this.landlordPlayedOnce = true;
    else this.farmerPlayedOnce[seat] = true;
    // 炸弹计数
    if (meld.kind === KIND.BOMB || meld.kind === KIND.ROCKET) this.bombs++;
    // 广播
    this.lastMeld = meld;
    this.lastPlayerSeat = seat;
    this.bcast({ type: MSG.PLAYED, seat, cards, meld });
    // 是否胜利
    if (this.hands[seat].length === 0) {
      this._settle(seat);
      return;
    }
    this._advanceTurn();
  }

  onPass(seat) {
    if (this.phase !== 'PLAYING') return;
    if (seat !== this.currentSeat) return;
    // 自由出时不能 pass
    if (!this._mustFollow()) {
      this._sendError(seat, '你必须出牌');
      return;
    }
    this.bcast({ type: MSG.PASSED, seat });
    this._advanceTurn();
  }

  _mustFollow() {
    // 如果当前轮到 lastPlayerSeat 出牌，说明前两人都 pass 了，自由出
    if (this.lastPlayerSeat === -1) return null;
    if (this.currentSeat === this.lastPlayerSeat) {
      // 来到了最后出牌人，重置
      this.lastMeld = null;
      this.lastPlayerSeat = -1;
      return null;
    }
    return this.lastMeld;
  }

  _advanceTurn() {
    this.currentSeat = (this.currentSeat + 1) % 3;
    // 检查是否回到 lastPlayerSeat：表示一轮 pass 完成，自由出
    let mustFollow = this.lastMeld;
    if (this.currentSeat === this.lastPlayerSeat) {
      mustFollow = null;
      this.lastMeld = null;
      this.lastPlayerSeat = -1;
    }
    this.bcast({ type: MSG.PLAY_TURN, seat: this.currentSeat, mustFollow });
  }

  _sendError(seat, text) {
    this._send(seat, { type: MSG.ERROR, text });
  }

  _settle(winnerSeat) {
    const landlordWon = (winnerSeat === this.landlordSeat);
    // 春天 / 反春天
    if (landlordWon) {
      // 春天：地主胜且两农民一次都没出过牌
      this.spring = this.farmerPlayedOnce.every((p, s) => s === this.landlordSeat || !p);
    } else {
      // 反春天：农民胜且地主只出过开局那一手（即地主只出过一次就结束）
      // 简化：地主只出过 1 手（即 landlordPlayedOnce 是首手且没再出）
      // 这里改用：地主除开首手后再没出过任何牌 = landlord 只在 currentSeat 第一次时出过
      // 简单近似：landlord 手牌出过且 farmer 一次没拦截 → 难精确，简化为：始终关闭反春天
      this.antiSpring = false;
    }
    let multiplier = this.scoreBid * Math.pow(2, this.bombs);
    if (this.spring) multiplier *= 2;
    const points = BASE_SCORE * multiplier;
    let scores = [0, 0, 0];
    if (landlordWon) {
      scores[this.landlordSeat] = points * 2;
      for (let s = 0; s < 3; s++) if (s !== this.landlordSeat) scores[s] = -points;
    } else {
      scores[this.landlordSeat] = -points * 2;
      for (let s = 0; s < 3; s++) if (s !== this.landlordSeat) scores[s] = points;
    }
    for (let s = 0; s < 3; s++) this.totalScore[s] += scores[s];
    this.phase = 'WAITING';
    this.bcast({
      type: MSG.RESULT,
      winnerSide: landlordWon ? 'landlord' : 'farmer',
      winnerSeat,
      scores,
      totalScore: this.totalScore,
      multiplier,
      spring: this.spring,
      bombs: this.bombs,
      landlordSeat: this.landlordSeat,
      hands: this.hands, // 亮牌
    });
  }
}
