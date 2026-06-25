// 牌型识别与比较
// 输出 { kind, main, len, extra } 或 null（非法）
//
// kind:
//   SINGLE         单张        main=rank, len=1
//   PAIR           对子        main=rank, len=2
//   TRIPLE         三张        main=rank, len=3
//   TRIPLE_S       三带一      main=rank, len=4
//   TRIPLE_P       三带对      main=rank, len=5
//   STRAIGHT       顺子        main=min rank, len=张数
//   PAIR_STRAIGHT  连对        main=min rank, len=对数*2
//   PLANE          飞机        main=min rank, len=三张组数*3
//   PLANE_S        飞机带单    main=min rank, len=三张组数, extra=带的单牌数
//   PLANE_P        飞机带对    main=min rank, len=三张组数, extra=带的对数
//   QUAD_S         四带二单    main=rank, len=4
//   QUAD_P         四带二对    main=rank, len=4
//   BOMB           炸弹        main=rank
//   ROCKET         王炸（双王）main=99
import { rank, countByRank } from './cards.js?v=5';

export const KIND = {
  SINGLE: 'SINGLE',
  PAIR: 'PAIR',
  TRIPLE: 'TRIPLE',
  TRIPLE_S: 'TRIPLE_S',
  TRIPLE_P: 'TRIPLE_P',
  STRAIGHT: 'STRAIGHT',
  PAIR_STRAIGHT: 'PAIR_STRAIGHT',
  PLANE: 'PLANE',
  PLANE_S: 'PLANE_S',
  PLANE_P: 'PLANE_P',
  QUAD_S: 'QUAD_S',
  QUAD_P: 'QUAD_P',
  BOMB: 'BOMB',
  ROCKET: 'ROCKET',
};

// 顺子允许的 rank 范围：3..A (3..14)，不含 2 (15) 和王
const STRAIGHT_MAX = 14;

export function identify(cards) {
  if (!cards || cards.length === 0) return null;
  const n = cards.length;
  const counts = countByRank(cards);
  const ranks = [...counts.keys()].sort((a,b)=>a-b);
  const vals = [...counts.values()].sort((a,b)=>b-a); // 降序

  // 王炸
  if (n === 2 && counts.get(16) === 1 && counts.get(17) === 1) {
    return { kind: KIND.ROCKET, main: 99, len: 2 };
  }
  if (n === 1) return { kind: KIND.SINGLE, main: ranks[0], len: 1 };
  if (n === 2 && vals[0] === 2) return { kind: KIND.PAIR, main: ranks[0], len: 2 };
  if (n === 3 && vals[0] === 3) return { kind: KIND.TRIPLE, main: ranks[0], len: 3 };

  if (n === 4) {
    if (vals[0] === 4) return { kind: KIND.BOMB, main: ranks.find(r => counts.get(r) === 4), len: 4 };
    if (vals[0] === 3) {
      // 三带一
      const main = ranks.find(r => counts.get(r) === 3);
      return { kind: KIND.TRIPLE_S, main, len: 4 };
    }
    return null;
  }

  if (n === 5) {
    // 三带对
    if (vals[0] === 3 && vals[1] === 2) {
      const main = ranks.find(r => counts.get(r) === 3);
      return { kind: KIND.TRIPLE_P, main, len: 5 };
    }
    // 顺子（5 张）
    if (vals[0] === 1 && isConsecutive(ranks, STRAIGHT_MAX)) {
      return { kind: KIND.STRAIGHT, main: ranks[0], len: 5 };
    }
    return null;
  }

  // 顺子（>=5 张，必须全部不同 rank 且连续，最大到 A）
  if (vals[0] === 1 && n >= 5 && isConsecutive(ranks, STRAIGHT_MAX)) {
    return { kind: KIND.STRAIGHT, main: ranks[0], len: n };
  }

  // 连对（每个 rank 出现 2 次，>= 3 对，连续，最大到 A）
  if (vals.every(v => v === 2) && ranks.length >= 3 && isConsecutive(ranks, STRAIGHT_MAX)) {
    return { kind: KIND.PAIR_STRAIGHT, main: ranks[0], len: n };
  }

  // 四带二（4 + 2 单 或 4 + 2 对）
  const fourRanks = ranks.filter(r => counts.get(r) === 4);
  if (fourRanks.length === 1 && n === 6) {
    // 4 + 1 + 1
    const others = ranks.filter(r => r !== fourRanks[0]);
    if (others.length === 2 && counts.get(others[0]) === 1 && counts.get(others[1]) === 1) {
      return { kind: KIND.QUAD_S, main: fourRanks[0], len: 4 };
    }
    return null;
  }
  if (fourRanks.length === 1 && n === 8) {
    // 4 + 2 + 2
    const others = ranks.filter(r => r !== fourRanks[0]);
    if (others.length === 2 && counts.get(others[0]) === 2 && counts.get(others[1]) === 2) {
      return { kind: KIND.QUAD_P, main: fourRanks[0], len: 4 };
    }
    return null;
  }

  // 飞机（>=2 个连续三张），可不带 / 带单 / 带对
  const tripleRanks = ranks.filter(r => counts.get(r) === 3).sort((a,b)=>a-b);
  if (tripleRanks.length >= 2 && isConsecutive(tripleRanks, STRAIGHT_MAX)) {
    const k = tripleRanks.length;
    // 纯飞机
    if (n === 3 * k) {
      // 必须所有牌都是这 k 个三张
      const remaining = ranks.filter(r => !tripleRanks.includes(r));
      if (remaining.length === 0) {
        return { kind: KIND.PLANE, main: tripleRanks[0], len: 3 * k };
      }
    }
    // 飞机带单：3k + k = 4k
    if (n === 4 * k) {
      const others = ranks.filter(r => !tripleRanks.includes(r));
      // 带的牌不能包含王炸搭配，也不能再形成新结构（这里允许带单牌，每个 rank 张数 1 或 2 但总数 = k）
      // 严格定义：带的部分是 k 张单牌，每张可以是不同 rank，但不能与三张 rank 重复；不允许炸弹拆开
      const extraTotal = others.reduce((s, r) => s + counts.get(r), 0);
      const hasFour = others.some(r => counts.get(r) === 4);
      if (extraTotal === k && !hasFour) {
        // 任何 1 张 or 2 张的组合都允许吗？标准规则：带 k 张单，不能带对（一对算作两张单这里也合法）
        // 简化：只要总数对，且无四张，就允许（包括对子拆成两个单）
        return { kind: KIND.PLANE_S, main: tripleRanks[0], len: k, extra: k };
      }
    }
    // 飞机带对：3k + 2k = 5k
    if (n === 5 * k) {
      const others = ranks.filter(r => !tripleRanks.includes(r));
      const allPairs = others.every(r => counts.get(r) === 2);
      if (allPairs && others.length === k) {
        return { kind: KIND.PLANE_P, main: tripleRanks[0], len: k, extra: k };
      }
    }
  }

  return null;
}

function isConsecutive(sortedRanks, maxRank) {
  for (let i = 0; i < sortedRanks.length; i++) {
    if (sortedRanks[i] > maxRank) return false;
    if (i > 0 && sortedRanks[i] !== sortedRanks[i-1] + 1) return false;
  }
  return true;
}

// 当前牌是否能压过上一手牌（上一手已识别）
export function beats(prev, next) {
  if (!next) return false;
  if (!prev) return true; // 自由出
  // 王炸最大
  if (next.kind === KIND.ROCKET) return true;
  if (prev.kind === KIND.ROCKET) return false;
  // 炸弹特殊
  if (next.kind === KIND.BOMB) {
    if (prev.kind === KIND.BOMB) return next.main > prev.main;
    return true;
  }
  if (prev.kind === KIND.BOMB) return false;
  // 同类型同长度比 main
  if (next.kind !== prev.kind) return false;
  if ((next.len || 0) !== (prev.len || 0)) return false;
  if ((next.extra || 0) !== (prev.extra || 0)) return false;
  return next.main > prev.main;
}

export function kindLabel(meld) {
  if (!meld) return '';
  switch (meld.kind) {
    case KIND.SINGLE: return '单';
    case KIND.PAIR: return '对';
    case KIND.TRIPLE: return '三';
    case KIND.TRIPLE_S: return '三带一';
    case KIND.TRIPLE_P: return '三带对';
    case KIND.STRAIGHT: return `${meld.len}连顺`;
    case KIND.PAIR_STRAIGHT: return `${meld.len/2}连对`;
    case KIND.PLANE: return `${meld.len/3}飞机`;
    case KIND.PLANE_S: return `${meld.len}飞机带${meld.extra}单`;
    case KIND.PLANE_P: return `${meld.len}飞机带${meld.extra}对`;
    case KIND.QUAD_S: return '四带二';
    case KIND.QUAD_P: return '四带两对';
    case KIND.BOMB: return '炸弹';
    case KIND.ROCKET: return '王炸';
  }
  return '?';
}

// 提示：在 hand 中找一组能压过 prev 的最小牌，找不到返回 null
// 简化实现：先实现单/对/三/炸弹/王炸的提示，组合牌型不做暴力搜索
export function hint(hand, prev) {
  if (!prev) {
    // 自由出：返回手里最小的单牌
    const sorted = [...hand].sort((a,b)=>rank(a)-rank(b));
    return [sorted[0]];
  }
  const counts = countByRank(hand);
  // 先找同类型更大的
  const tryFindSame = () => {
    if (prev.kind === KIND.SINGLE) {
      const cands = [...counts.keys()].filter(r => r > prev.main).sort((a,b)=>a-b);
      for (const r of cands) {
        const c = hand.find(x => rank(x) === r);
        if (c !== undefined) return [c];
      }
    }
    if (prev.kind === KIND.PAIR) {
      const cands = [...counts.keys()].filter(r => r > prev.main && counts.get(r) >= 2).sort((a,b)=>a-b);
      for (const r of cands) {
        const cs = hand.filter(x => rank(x) === r).slice(0, 2);
        if (cs.length === 2) return cs;
      }
    }
    if (prev.kind === KIND.TRIPLE) {
      const cands = [...counts.keys()].filter(r => r > prev.main && counts.get(r) >= 3).sort((a,b)=>a-b);
      for (const r of cands) {
        return hand.filter(x => rank(x) === r).slice(0, 3);
      }
    }
    return null;
  };
  const same = tryFindSame();
  if (same) return same;
  // 找炸弹
  if (prev.kind !== KIND.BOMB && prev.kind !== KIND.ROCKET) {
    for (const [r, c] of counts) {
      if (c === 4) {
        return hand.filter(x => rank(x) === r);
      }
    }
  }
  // 王炸
  if (counts.get(16) === 1 && counts.get(17) === 1) {
    return hand.filter(x => rank(x) === 16 || rank(x) === 17);
  }
  return null;
}
