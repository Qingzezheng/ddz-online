// 中国象棋棋盘 Canvas 渲染 + 交互
import { PIECE_NAMES, RED, BLACK, side, kind, legalMoves } from './rules.js?v=5';

const COLS = 9, ROWS = 10;
let PADDING = 22;  // 边距（动态：手机上更小）
let CELL = 56;     // 单元格大小（动态计算）
let RADIUS = 22;   // 棋子半径

let canvas, ctx;
let board = null;
let mySide = RED;       // 我执什么
let turnSide = RED;     // 当前轮到谁
let selected = null;    // {x, y}
let legalDots = [];     // 选中棋子的合法落点
let lastMove = null;    // {fx, fy, tx, ty}
let onMoveCb = null;    // (fx, fy, tx, ty) => void
let inCheckSide = null; // 标红某方将（如有）

export function initBoard(canvasEl, opts) {
  canvas = canvasEl;
  ctx = canvas.getContext('2d');
  // 阻止双击缩放、长按选中等手势
  canvas.style.touchAction = 'manipulation';
  canvas.style.webkitUserSelect = 'none';
  canvas.style.userSelect = 'none';
  resize();
  canvas.addEventListener('pointerdown', onClick);
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 100));
}

export function setBoard(newBoard, newMySide, newTurnSide, opts = {}) {
  board = newBoard;
  mySide = newMySide;
  turnSide = newTurnSide;
  if (opts.lastMove !== undefined) lastMove = opts.lastMove;
  if (opts.inCheckSide !== undefined) inCheckSide = opts.inCheckSide;
  selected = null;
  legalDots = [];
  draw();
}

export function setOnMove(cb) { onMoveCb = cb; }

function resize() {
  if (!canvas) return;
  const parent = canvas.parentElement;
  // 父容器内宽内高（去掉 padding 后的可用空间）
  const cs = window.getComputedStyle(parent);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const availW = Math.max(220, parent.clientWidth - padX);
  const availH = Math.max(280, parent.clientHeight - padY);
  // 手机：边距更小让棋盘更大
  const isMobile = window.innerWidth <= 720;
  PADDING = isMobile ? 14 : 22;
  // 棋盘内部网格 8 列 × 9 行，加 2*PADDING
  // 由 CELL 推宽高：W = 8*CELL + 2*PADDING, H = 9*CELL + 2*PADDING
  const cellByW = (availW - 2 * PADDING) / 8;
  const cellByH = (availH - 2 * PADDING) / 9;
  let cell = Math.floor(Math.min(cellByW, cellByH));
  // 桌面端给个上限，避免棋子过大不美观；手机端不限制
  const cellMax = isMobile ? 999 : 64;
  cell = Math.max(28, Math.min(cell, cellMax));
  CELL = cell;
  RADIUS = cell * 0.43;
  const w = cell * 8 + 2 * PADDING;
  const h = cell * 9 + 2 * PADDING;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

// 屏幕坐标 → 棋盘坐标。对于黑方视角，棋盘上下翻转
function screenToBoard(px, py) {
  const cx = Math.round((px - PADDING) / CELL);
  const cy = Math.round((py - PADDING) / CELL);
  if (cx < 0 || cx > 8 || cy < 0 || cy > 9) return null;
  if (mySide === BLACK) {
    return { x: 8 - cx, y: 9 - cy };
  }
  return { x: cx, y: cy };
}

function boardToScreen(bx, by) {
  let cx = bx, cy = by;
  if (mySide === BLACK) { cx = 8 - bx; cy = 9 - by; }
  return { x: PADDING + cx * CELL, y: PADDING + cy * CELL };
}

function onClick(ev) {
  if (!board) return;
  if (turnSide !== mySide) return; // 不是我的回合
  const rect = canvas.getBoundingClientRect();
  const px = ev.clientX - rect.left;
  const py = ev.clientY - rect.top;
  const pos = screenToBoard(px, py);
  if (!pos) return;
  const piece = board[pos.y][pos.x];
  if (selected) {
    // 已选中：尝试落子
    const isLegal = legalDots.some(d => d.x === pos.x && d.y === pos.y);
    if (isLegal) {
      onMoveCb && onMoveCb(selected.x, selected.y, pos.x, pos.y);
      selected = null;
      legalDots = [];
      draw();
      return;
    }
    // 点到自己另一个子：换选
    if (piece && side(piece) === mySide) {
      selected = pos;
      legalDots = legalMoves(board, pos.x, pos.y);
      draw();
      return;
    }
    // 否则取消选中
    selected = null;
    legalDots = [];
    draw();
    return;
  }
  // 没选中：选自己的子
  if (piece && side(piece) === mySide) {
    selected = pos;
    legalDots = legalMoves(board, pos.x, pos.y);
    draw();
  }
}

function draw() {
  if (!ctx) return;
  const w = canvas.width / window.devicePixelRatio;
  const h = canvas.height / window.devicePixelRatio;
  // 木色底
  ctx.fillStyle = '#f0d9a3';
  ctx.fillRect(0, 0, w, h);

  // 网格
  ctx.strokeStyle = '#5a3a16';
  ctx.lineWidth = 1.2;
  // 9 列竖线（楚河汉界处分开画）
  for (let x = 0; x < 9; x++) {
    const sx = PADDING + x * CELL;
    if (x === 0 || x === 8) {
      // 最外两根贯通
      ctx.beginPath();
      ctx.moveTo(sx, PADDING);
      ctx.lineTo(sx, PADDING + 9 * CELL);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(sx, PADDING);
      ctx.lineTo(sx, PADDING + 4 * CELL);
      ctx.moveTo(sx, PADDING + 5 * CELL);
      ctx.lineTo(sx, PADDING + 9 * CELL);
      ctx.stroke();
    }
  }
  // 10 行横线
  for (let y = 0; y < 10; y++) {
    const sy = PADDING + y * CELL;
    ctx.beginPath();
    ctx.moveTo(PADDING, sy);
    ctx.lineTo(PADDING + 8 * CELL, sy);
    ctx.stroke();
  }
  // 九宫格斜线
  ctx.beginPath();
  ctx.moveTo(PADDING + 3 * CELL, PADDING);
  ctx.lineTo(PADDING + 5 * CELL, PADDING + 2 * CELL);
  ctx.moveTo(PADDING + 5 * CELL, PADDING);
  ctx.lineTo(PADDING + 3 * CELL, PADDING + 2 * CELL);
  ctx.moveTo(PADDING + 3 * CELL, PADDING + 7 * CELL);
  ctx.lineTo(PADDING + 5 * CELL, PADDING + 9 * CELL);
  ctx.moveTo(PADDING + 5 * CELL, PADDING + 7 * CELL);
  ctx.lineTo(PADDING + 3 * CELL, PADDING + 9 * CELL);
  ctx.stroke();

  // 楚河汉界
  ctx.fillStyle = '#5a3a16';
  ctx.font = 'bold ' + Math.floor(CELL * 0.5) + 'px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const midY = PADDING + 4.5 * CELL;
  if (mySide === RED) {
    ctx.fillText('楚 河', PADDING + 1.5 * CELL, midY);
    ctx.fillText('汉 界', PADDING + 6.5 * CELL, midY);
  } else {
    ctx.fillText('汉 界', PADDING + 1.5 * CELL, midY);
    ctx.fillText('楚 河', PADDING + 6.5 * CELL, midY);
  }

  // 上一手提示
  if (lastMove) {
    const f = boardToScreen(lastMove.fx, lastMove.fy);
    const t = boardToScreen(lastMove.tx, lastMove.ty);
    ctx.fillStyle = 'rgba(245, 197, 24, 0.35)';
    ctx.beginPath(); ctx.arc(f.x, f.y, RADIUS + 2, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(t.x, t.y, RADIUS + 2, 0, Math.PI*2); ctx.fill();
  }

  // 棋子
  if (board) {
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const p = board[y][x];
        if (!p) continue;
        const s = boardToScreen(x, y);
        drawPiece(s.x, s.y, p, selected && selected.x === x && selected.y === y);
      }
    }
  }

  // 合法落点
  ctx.fillStyle = 'rgba(58, 130, 79, 0.55)';
  for (const d of legalDots) {
    const s = boardToScreen(d.x, d.y);
    const target = board[d.y][d.x];
    if (target) {
      // 吃子：画红圈
      ctx.strokeStyle = 'rgba(220, 60, 60, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(s.x, s.y, RADIUS + 3, 0, Math.PI*2); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(s.x, s.y, 6, 0, Math.PI*2); ctx.fill();
    }
  }

  // 将军提示：将所在格画红框
  if (inCheckSide && board) {
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const p = board[y][x];
        if (p && kind(p) === 'K' && side(p) === inCheckSide) {
          const s = boardToScreen(x, y);
          ctx.strokeStyle = '#d63b3b';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(s.x, s.y, RADIUS + 4, 0, Math.PI*2); ctx.stroke();
        }
      }
    }
  }
}

function drawPiece(cx, cy, piece, isSelected) {
  const isRed = side(piece) === RED;
  // 阴影
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.arc(cx + 1, cy + 2, RADIUS, 0, Math.PI*2); ctx.fill();
  // 底
  const grd = ctx.createRadialGradient(cx - RADIUS/3, cy - RADIUS/3, RADIUS/4, cx, cy, RADIUS);
  grd.addColorStop(0, '#fff5d8');
  grd.addColorStop(1, '#e7c787');
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.arc(cx, cy, RADIUS, 0, Math.PI*2); ctx.fill();
  // 边
  ctx.strokeStyle = isSelected ? '#f5c518' : '#5a3a16';
  ctx.lineWidth = isSelected ? 3 : 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, RADIUS, 0, Math.PI*2); ctx.stroke();
  // 字
  ctx.fillStyle = isRed ? '#c62828' : '#1a1a1a';
  ctx.font = 'bold ' + Math.floor(RADIUS * 1.2) + 'px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(PIECE_NAMES[piece] || '?', cx, cy + 1);
}
