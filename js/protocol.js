// 消息协议常量
export const MSG = {
  HELLO: 'hello',         // C→H {name}
  WELCOME: 'welcome',     // H→C {selfId, players}
  ROSTER: 'roster',       // H→C广播 {players:[{id,name,seat,ready}]}
  READY: 'ready',         // C→H {ready}
  START: 'start',         // H→广播（游戏开始）
  DEAL: 'deal',           // H→C私发 {hand}
  BID_TURN: 'bid_turn',   // H→广播 {seat}（轮到谁叫分）
  BID: 'bid',             // C→H {score}
  BID_RESULT: 'bid_result', // H→广播 {seat, score}
  LANDLORD: 'landlord',   // H→广播 {seat, bottom, multiplier, scoreBid}
  PLAY_TURN: 'play_turn', // H→广播 {seat, mustFollow?:meld}（轮到谁出牌；mustFollow=null 表示自由出）
  PLAY: 'play',           // C→H {cards}
  PASS: 'pass',           // C→H
  PLAYED: 'played',       // H→广播 {seat, cards, meld}
  PASSED: 'passed',       // H→广播 {seat}
  RESULT: 'result',       // H→广播 {winnerSide, scores, multiplier, spring}
  REDEAL: 'redeal',       // H→广播（全不叫，重发）
  CHAT: 'chat',           // 双向 {seat, name, text}
  ERROR: 'error',         // H→C {text}
  // 中国象棋
  XQ_START: 'xq_start',   // H→广播 {board, sideOfSeat, turnSide}
  XQ_MOVE: 'xq_move',     // C→H {fx,fy,tx,ty}; H→广播 {seat, fx,fy,tx,ty, board, turnSide, inCheck, captured}
  XQ_RESULT: 'xq_result', // H→广播 {winnerSide, reason?}
  XQ_RESIGN: 'xq_resign', // C→H 认输
};
