// 牌 id 编码：0..51 = 四花色 * 13 张，52 = 小王，53 = 大王
// 花色顺序：0 ♠ 1 ♥ 2 ♣ 3 ♦
// 点数顺序：0..12 对应 3,4,5,6,7,8,9,10,J,Q,K,A,2

export const SUITS = ['♠','♥','♣','♦'];
export const FACES = ['3','4','5','6','7','8','9','10','J','Q','K','A','2'];

export function isJoker(c) { return c >= 52; }
export function suit(c) { return isJoker(c) ? -1 : Math.floor(c / 13); }
export function face(c) { return isJoker(c) ? -1 : c % 13; }

// rank: 3..2 → 3..15, 小王 = 16, 大王 = 17
export function rank(c) {
  if (c === 52) return 16;
  if (c === 53) return 17;
  return c % 13 + 3;
}

export function isRed(c) {
  if (c === 52) return false;
  if (c === 53) return true;
  const s = suit(c);
  return s === 1 || s === 3;
}

export function label(c) {
  if (c === 52) return 'JOKER小';
  if (c === 53) return 'JOKER大';
  return SUITS[suit(c)] + FACES[face(c)];
}

export function shortLabel(c) {
  if (c === 52) return 'jo';
  if (c === 53) return 'JO';
  return FACES[face(c)];
}

export function buildDeck() {
  const deck = [];
  for (let i = 0; i < 54; i++) deck.push(i);
  return deck;
}

// Fisher-Yates 洗牌
export function shuffle(deck) {
  const a = [...deck];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 按 rank 升序、同 rank 按花色（红桃>方块>黑桃>梅花，与显示无关，仅稳定）
export function sortHand(hand) {
  return [...hand].sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    if (ra !== rb) return ra - rb;
    return a - b;
  });
}

// 统计每个 rank 的张数 { rank: count }
export function countByRank(cards) {
  const m = new Map();
  for (const c of cards) {
    const r = rank(c);
    m.set(r, (m.get(r) || 0) + 1);
  }
  return m;
}

// 从手牌中按 rank 移除指定张数的牌；返回移除掉这些牌后的剩余手牌（用于出牌后）
export function removeCards(hand, toRemove) {
  const copy = [...hand];
  for (const c of toRemove) {
    const idx = copy.indexOf(c);
    if (idx >= 0) copy.splice(idx, 1);
  }
  return copy;
}
