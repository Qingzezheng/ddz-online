// 中国象棋规则引擎
// 棋盘坐标：x 0..8（9列），y 0..9（10行）
// 红方（R）在底部 y=7..9，黑方（B）在顶部 y=0..2
//
// 棋子代号：K将/帅 A士 B象/相 N马 R车 C炮 P兵/卒
// 阵营 + 类型 = 字符串如 'RK'(红帅) 'BN'(黑马)
//
// 棋盘表示：board[y][x] = 棋子字符串 或 null
// 落点表示：{x, y}

export const RED = 'R';
export const BLACK = 'B';
export const PIECE_NAMES = {
  RK:'帅', RA:'仕', RB:'相', RN:'马', RR:'车', RC:'炮', RP:'兵',
  BK:'将', BA:'士', BB:'象', BN:'馬', BR:'車', BC:'砲', BP:'卒',
};

export function initialBoard() {
  // 标准开局
  const empty = () => Array.from({length:9}, () => null);
  const b = Array.from({length:10}, empty);
  // 黑方（顶部）
  b[0] = ['BR','BN','BB','BA','BK','BA','BB','BN','BR'];
  b[2][1] = 'BC'; b[2][7] = 'BC';
  for (const x of [0,2,4,6,8]) b[3][x] = 'BP';
  // 红方（底部）
  b[9] = ['RR','RN','RB','RA','RK','RA','RB','RN','RR'];
  b[7][1] = 'RC'; b[7][7] = 'RC';
  for (const x of [0,2,4,6,8]) b[6][x] = 'RP';
  return b;
}

export function side(piece) { return piece ? piece[0] : null; }
export function kind(piece) { return piece ? piece[1] : null; }
export function opp(s) { return s === RED ? BLACK : RED; }

export function inBoard(x, y) {
  return x >= 0 && x < 9 && y >= 0 && y < 10;
}

// 九宫格判定（按阵营）
function inPalace(s, x, y) {
  if (x < 3 || x > 5) return false;
  if (s === RED) return y >= 7 && y <= 9;
  return y >= 0 && y <= 2;
}

// 是否在己方半场（用于象、卒）
function ownSide(s, y) {
  if (s === RED) return y >= 5;
  return y <= 4;
}

// 生成某个棋子的所有伪合法走法（不考虑送将/被将军）
export function pseudoMoves(board, fx, fy) {
  const piece = board[fy][fx];
  if (!piece) return [];
  const s = side(piece);
  const k = kind(piece);
  const moves = [];
  const push = (x, y) => {
    if (!inBoard(x, y)) return;
    const t = board[y][x];
    if (!t || side(t) !== s) moves.push({ x, y });
  };

  if (k === 'K') {
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = fx + dx, ny = fy + dy;
      if (inPalace(s, nx, ny)) push(nx, ny);
    }
  } else if (k === 'A') {
    for (const [dx, dy] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
      const nx = fx + dx, ny = fy + dy;
      if (inPalace(s, nx, ny)) push(nx, ny);
    }
  } else if (k === 'B') {
    // 象：田字步，不过河，蹩象眼
    for (const [dx, dy] of [[2,2],[2,-2],[-2,2],[-2,-2]]) {
      const nx = fx + dx, ny = fy + dy;
      if (!inBoard(nx, ny)) continue;
      if (!ownSide(s, ny)) continue;
      const eyeX = fx + dx/2, eyeY = fy + dy/2;
      if (board[eyeY][eyeX]) continue; // 蹩腿
      push(nx, ny);
    }
  } else if (k === 'N') {
    // 马：日字步，蹩马腿
    const candidates = [
      { dx: 1, dy: 2, blockX: 0, blockY: 1 },
      { dx: -1, dy: 2, blockX: 0, blockY: 1 },
      { dx: 1, dy: -2, blockX: 0, blockY: -1 },
      { dx: -1, dy: -2, blockX: 0, blockY: -1 },
      { dx: 2, dy: 1, blockX: 1, blockY: 0 },
      { dx: 2, dy: -1, blockX: 1, blockY: 0 },
      { dx: -2, dy: 1, blockX: -1, blockY: 0 },
      { dx: -2, dy: -1, blockX: -1, blockY: 0 },
    ];
    for (const c of candidates) {
      const nx = fx + c.dx, ny = fy + c.dy;
      if (!inBoard(nx, ny)) continue;
      if (board[fy + c.blockY][fx + c.blockX]) continue;
      push(nx, ny);
    }
  } else if (k === 'R') {
    // 车：四方向直走
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      let nx = fx + dx, ny = fy + dy;
      while (inBoard(nx, ny)) {
        const t = board[ny][nx];
        if (!t) { moves.push({x:nx, y:ny}); }
        else { if (side(t) !== s) moves.push({x:nx, y:ny}); break; }
        nx += dx; ny += dy;
      }
    }
  } else if (k === 'C') {
    // 炮：直走，吃子需翻一山
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      let nx = fx + dx, ny = fy + dy;
      // 没遇山时，走法同车（不能吃）
      while (inBoard(nx, ny) && !board[ny][nx]) {
        moves.push({x:nx, y:ny});
        nx += dx; ny += dy;
      }
      // 跨过一个棋子后，遇到的第一个棋子如果是敌方可吃
      if (inBoard(nx, ny)) {
        nx += dx; ny += dy;
        while (inBoard(nx, ny)) {
          const t = board[ny][nx];
          if (t) {
            if (side(t) !== s) moves.push({x:nx, y:ny});
            break;
          }
          nx += dx; ny += dy;
        }
      }
    }
  } else if (k === 'P') {
    // 兵/卒：未过河只能向前；过河后可左右
    const forward = (s === RED) ? -1 : 1;
    push(fx, fy + forward);
    if (!ownSide(s, fy)) {
      push(fx + 1, fy);
      push(fx - 1, fy);
    }
  }
  return moves;
}

// 找到指定阵营的将/帅位置
function findKing(board, s) {
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 9; x++) {
      const p = board[y][x];
      if (p && side(p) === s && kind(p) === 'K') return {x, y};
    }
  }
  return null;
}

// 将帅照面：同列中间无子则照面
function kingsFacing(board) {
  const r = findKing(board, RED);
  const b = findKing(board, BLACK);
  if (!r || !b || r.x !== b.x) return false;
  const x = r.x;
  const yMin = Math.min(r.y, b.y) + 1;
  const yMax = Math.max(r.y, b.y);
  for (let y = yMin; y < yMax; y++) {
    if (board[y][x]) return false;
  }
  return true;
}

// 某方将是否被将军（敌方任一棋子能吃到我方将）
export function isInCheck(board, s) {
  if (kingsFacing(board)) return true;
  const king = findKing(board, s);
  if (!king) return true; // 将都没了，按被吃算
  const enemy = opp(s);
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 9; x++) {
      const p = board[y][x];
      if (!p || side(p) !== enemy) continue;
      const moves = pseudoMoves(board, x, y);
      if (moves.some(m => m.x === king.x && m.y === king.y)) return true;
    }
  }
  return false;
}

// 应用一步走子，返回新棋盘（不修改原棋盘）
export function applyMove(board, fx, fy, tx, ty) {
  const nb = board.map(row => row.slice());
  nb[ty][tx] = nb[fy][fx];
  nb[fy][fx] = null;
  return nb;
}

// 合法走法：伪合法 ∩ 走完后己方不被将
export function legalMoves(board, fx, fy) {
  const piece = board[fy][fx];
  if (!piece) return [];
  const s = side(piece);
  const pseudos = pseudoMoves(board, fx, fy);
  return pseudos.filter(m => {
    const nb = applyMove(board, fx, fy, m.x, m.y);
    return !isInCheck(nb, s);
  });
}

// 该方是否还有任何合法走法（无 = 将死或困毙）
export function hasAnyLegalMove(board, s) {
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 9; x++) {
      const p = board[y][x];
      if (!p || side(p) !== s) continue;
      if (legalMoves(board, x, y).length > 0) return true;
    }
  }
  return false;
}

// 判断走子是否合法（用于房主校验）
export function isLegalMove(board, s, fx, fy, tx, ty) {
  if (!inBoard(fx, fy) || !inBoard(tx, ty)) return false;
  const piece = board[fy][fx];
  if (!piece || side(piece) !== s) return false;
  return legalMoves(board, fx, fy).some(m => m.x === tx && m.y === ty);
}
