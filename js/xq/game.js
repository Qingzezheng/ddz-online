// 中国象棋状态机（房主权威）
// 2 人，座位 0=房主，座位 1=客户端
// 红方先手，谁是红方在 start 时随机决定（也可以让房主选）
import { initialBoard, isLegalMove, applyMove, isInCheck, hasAnyLegalMove, opp, RED, BLACK, side } from './rules.js?v=5';
import { MSG } from '../protocol.js?v=5';

export class XqHost {
  constructor(players, broadcast, sendToSeat) {
    this.players = players;
    this.bcast = broadcast;
    this.sendToSeat = sendToSeat;
    this.phase = 'WAITING';
    this.board = null;
    this.turnSide = RED;        // 当前轮到谁
    this.sideOfSeat = {};       // seat -> 'R'/'B'
  }

  start() {
    if (this.players.length !== 2) return;
    this.phase = 'PLAYING';
    this.board = initialBoard();
    this.turnSide = RED;
    // 随机分配红黑
    const redSeat = Math.random() < 0.5 ? 0 : 1;
    this.sideOfSeat[redSeat] = RED;
    this.sideOfSeat[1 - redSeat] = BLACK;
    this.bcast({
      type: MSG.XQ_START,
      board: this.board,
      sideOfSeat: this.sideOfSeat,
      turnSide: this.turnSide,
    });
  }

  onMove(seat, fx, fy, tx, ty) {
    if (this.phase !== 'PLAYING') return;
    const mySide = this.sideOfSeat[seat];
    if (mySide !== this.turnSide) {
      this.sendToSeat(seat, { type: MSG.ERROR, text: '不是你的回合' });
      return;
    }
    if (!isLegalMove(this.board, mySide, fx, fy, tx, ty)) {
      this.sendToSeat(seat, { type: MSG.ERROR, text: '走法不合法' });
      return;
    }
    const captured = this.board[ty][tx];
    this.board = applyMove(this.board, fx, fy, tx, ty);
    this.turnSide = opp(this.turnSide);
    const inCheck = isInCheck(this.board, this.turnSide);
    const hasMove = hasAnyLegalMove(this.board, this.turnSide);
    let winnerSide = null;
    if (!hasMove) winnerSide = mySide; // 对方无棋可走 → 自己胜
    this.bcast({
      type: MSG.XQ_MOVE,
      seat, fx, fy, tx, ty,
      captured: !!captured,
      capturedPiece: captured,
      board: this.board,
      turnSide: this.turnSide,
      inCheck,
    });
    if (winnerSide) {
      this.phase = 'WAITING';
      this.bcast({ type: MSG.XQ_RESULT, winnerSide });
    }
  }

  onResign(seat) {
    if (this.phase !== 'PLAYING') return;
    const mySide = this.sideOfSeat[seat];
    this.phase = 'WAITING';
    this.bcast({ type: MSG.XQ_RESULT, winnerSide: opp(mySide), reason: 'resign' });
  }
}
