// 大厅与等待室 UI 帮助
export function renderPlayerList(ul, players, mySeat) {
  ul.innerHTML = '';
  for (const p of players) {
    const li = document.createElement('li');
    const meTag = p.seat === mySeat ? ' (你)' : '';
    li.innerHTML = `
      <span>座位 ${p.seat + 1}: <b>${escapeHtml(p.name)}</b>${meTag}</span>
      <span class="${p.ready ? 'ready' : 'not-ready'}">${p.ready ? '✓ 已准备' : '等待中...'}</span>
    `;
    ul.appendChild(li);
  }
}

export function appendChat(log, name, text, isSys = false) {
  const div = document.createElement('div');
  div.className = isSys ? 'msg sys' : 'msg';
  if (isSys) {
    div.textContent = text;
  } else {
    div.innerHTML = `<b>${escapeHtml(name)}:</b> ${escapeHtml(text)}`;
  }
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}
