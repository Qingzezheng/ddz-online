// PeerJS 封装：房主 / 客户端 两种角色
// 房主：注册可读 ID，监听 connection，存储所有客户端连接
// 客户端：拨号到房主，单条连接
//
// 对外接口：
//   const net = new Net();
//   await net.host(roomId);     // 创建房间
//   await net.join(roomId);     // 加入房间
//   net.on('open', cb)          // 网络就绪（房主：peer 注册成功；客户端：DataChannel 打开）
//   net.on('peer-join', cb)     // 房主：有客户端连入 ({connId})
//   net.on('peer-leave', cb)    // 房主：客户端断开
//   net.on('message', cb)       // 收到消息 ({from, data})  from 仅房主用
//   net.on('close', cb)         // 连接断开（房主：peer 销毁；客户端：与房主连接断开）
//   net.on('error', cb)
//   net.send(data)              // 客户端：发给房主
//   net.broadcast(data)         // 房主：发给所有客户端
//   net.sendTo(connId, data)    // 房主：发给指定客户端

const ROOM_PREFIX = 'ddz-online-'; // 避免和 PeerJS 公共服务器上其他人撞 ID

export function randomRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export class Net {
  constructor() {
    this.peer = null;
    this.isHost = false;
    this.conns = new Map(); // host: connId -> DataConnection
    this.conn = null;       // client: DataConnection to host
    this.listeners = new Map();
    this.roomId = null;
  }

  on(event, cb) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(cb);
  }
  emit(event, ...args) {
    const cbs = this.listeners.get(event) || [];
    for (const cb of cbs) {
      try { cb(...args); } catch (e) { console.error('listener error', e); }
    }
  }

  async host(roomId) {
    this.isHost = true;
    this.roomId = roomId;
    const fullId = ROOM_PREFIX + roomId;
    this.peer = new window.Peer(fullId, { debug: 1 });
    await this._waitOpen(this.peer);

    this.peer.on('connection', (conn) => {
      this.conns.set(conn.peer, conn);
      conn.on('open', () => this.emit('peer-join', { connId: conn.peer }));
      conn.on('data', (data) => this.emit('message', { from: conn.peer, data }));
      conn.on('close', () => {
        this.conns.delete(conn.peer);
        this.emit('peer-leave', { connId: conn.peer });
      });
      conn.on('error', (err) => {
        console.warn('peer conn error', err);
      });
    });

    this.peer.on('disconnected', () => {
      try { this.peer.reconnect(); } catch (e) {}
    });
    this.peer.on('close', () => this.emit('close'));
    this.peer.on('error', (err) => this.emit('error', err));

    this.emit('open');
  }

  async join(roomId) {
    this.isHost = false;
    this.roomId = roomId;
    this.peer = new window.Peer(undefined, { debug: 1 });
    await this._waitOpen(this.peer);

    this.peer.on('error', (err) => this.emit('error', err));
    this.peer.on('close', () => this.emit('close'));

    const conn = this.peer.connect(ROOM_PREFIX + roomId, { reliable: true });
    this.conn = conn;
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('连接超时，请检查房间号')), 15000);
      conn.on('open', () => { clearTimeout(t); resolve(); });
      conn.on('error', (e) => { clearTimeout(t); reject(e); });
    });

    conn.on('data', (data) => this.emit('message', { from: 'host', data }));
    conn.on('close', () => this.emit('close'));

    this.emit('open');
  }

  _waitOpen(peer) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('信令服务器连接超时')), 15000);
      peer.on('open', () => { clearTimeout(t); resolve(); });
      peer.on('error', (err) => {
        clearTimeout(t);
        // unavailable-id：房间号已被占用（可能你自己之前的会话残留）
        reject(err);
      });
    });
  }

  send(data) {
    if (this.isHost) throw new Error('host should use broadcast/sendTo');
    if (!this.conn) { console.warn('[ddz][net] send: no conn', data); return; }
    if (!this.conn.open) { console.warn('[ddz][net] send: conn not open', data); return; }
    this.conn.send(data);
  }
  broadcast(data) {
    let n = 0;
    for (const conn of this.conns.values()) {
      if (conn.open) { conn.send(data); n++; }
      else console.warn('[ddz][net] broadcast skip closed conn', conn.peer);
    }
    console.log('[ddz][net] broadcast to', n, 'peers, type=' + data.type);
  }
  sendTo(connId, data) {
    const c = this.conns.get(connId);
    if (!c) { console.warn('[ddz][net] sendTo: no conn', connId); return; }
    if (!c.open) { console.warn('[ddz][net] sendTo: not open', connId); return; }
    c.send(data);
  }

  destroy() {
    try { this.conn?.close(); } catch (e) {}
    for (const c of this.conns.values()) { try { c.close(); } catch (e) {} }
    try { this.peer?.destroy(); } catch (e) {}
    this.conns.clear();
    this.conn = null;
    this.peer = null;
  }
}
