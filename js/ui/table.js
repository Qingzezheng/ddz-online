// 牌桌渲染：手牌、出牌区、座位
import { SUITS, FACES, rank, face, suit, isJoker, isRed } from '../cards.js?v=5';

export function cardEl(card, opts = {}) {
  const el = document.createElement('div');
  el.className = 'card';
  if (opts.mini) el.classList.add('card-mini');
  if (isJoker(card)) {
    el.classList.add(card === 53 ? 'joker-big' : 'joker-small');
    el.dataset.card = card;
    el.innerHTML = `
      <span class="corner corner-tl">JOKER</span>
      <span class="center-pip">${card === 53 ? '大' : '小'}</span>
      <span class="corner corner-br">JOKER</span>
    `;
    return el;
  }
  const f = FACES[face(card)];
  const s = SUITS[suit(card)];
  if (isRed(card)) el.classList.add('red');
  el.dataset.card = card;
  el.innerHTML = `
    <span class="corner corner-tl">${f}<br/>${s}</span>
    <span class="center-pip">${s}</span>
    <span class="corner corner-br">${f}<br/>${s}</span>
  `;
  return el;
}

export function renderCards(container, cards, opts = {}) {
  container.innerHTML = '';
  if (!cards || cards.length === 0) return;
  for (const c of cards) {
    const el = cardEl(c, opts);
    if (opts.onClick) {
      el.addEventListener('click', () => opts.onClick(c, el));
    } else {
      el.classList.add('disabled');
    }
    container.appendChild(el);
  }
}

export function renderPass(container) {
  container.innerHTML = '<div class="pass">不要</div>';
}
