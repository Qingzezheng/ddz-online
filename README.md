# 斗地主联机大厅

一个零后端的斗地主联机网页，托管在 GitHub Pages 上，通过 **WebRTC P2P (PeerJS)** 让朋友远程联机。

## 玩法
1. 任意一人点「创建房间」拿到一个 6 位房间号，分享链接给两位朋友
2. 朋友打开链接（或手动输入房间号）加入
3. 三人都点「我准备好了」后自动发牌
4. 叫地主 → 出牌 → 结算，按经典斗地主规则

## 本地预览
```bash
cd ddz-online
python3 -m http.server 8000
# 浏览器访问 http://localhost:8000/
# 开 3 个窗口（或 1 正常 + 2 隐身）就能自己和自己玩
```

## 部署到 GitHub Pages

```bash
cd ddz-online
git init
git add .
git commit -m "init: 斗地主联机大厅"

# 用 gh CLI 一步搞定
gh repo create ddz-online --public --source=. --push

# 或者手动：
# 1. 在 github.com 新建空仓库 ddz-online
# 2. git remote add origin git@github.com:<你的用户名>/ddz-online.git
# 3. git push -u origin main
```

启用 Pages：
- 进入 GitHub 仓库 → **Settings** → **Pages**
- **Source** 选 `Deploy from a branch`
- **Branch** 选 `main`，目录 `/ (root)`，保存
- 等 1-2 分钟后访问 `https://<你的用户名>.github.io/ddz-online/`

## 技术栈
- 纯静态：HTML / CSS / 原生 ES Modules，**零构建**
- 联机：[PeerJS](https://peerjs.com/) WebRTC + 公共信令服务器
- 拓扑：星型，房主作为权威服务器校验并广播

## 已知限制
- 没有 TURN 服务器：极少数对称 NAT 环境可能连不上
- 房主关闭页面 = 房间销毁
- 单局结算无持久化积分
