# dsh-onenat

<p align="center">
  <strong>在 DeepSeek Harness (DSH) 原生输入框里直接用 <code>@</code> 调用远程 DSH 子智能体与 oneNat 资源。</strong>
</p>

<p align="center">
  <a href="README.md">English</a> | <strong>简体中文</strong>
</p>

<p align="center">
  <a href="https://github.com/toddpan/dsh-onenat/releases"><img src="https://img.shields.io/github/v/release/toddpan/dsh-onenat?color=blue&label=Release" alt="Release"></a>
  <a href="https://www.npmjs.com/package/dsh-onenat"><img src="https://img.shields.io/npm/v/dsh-onenat?color=cb3837" alt="npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-BSD--3--Clause-green" alt="License"></a>
</p>

---

**dsh-onenat** 将你的 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 连接到 **[oneNat](https://github.com/toddpan/onenat)**，自动发现账号下所有在线的 `dsh-web-service` 节点、SSH 主机与 HTTP 服务，让你直接在 DSH 原生聊天框里敲 `@` 即可委派任务给远程子智能体或注入内网资源上下文。

没有第二套聊天界面、无需手工记端口、告别来回粘贴密钥：

- **⚡ 一键登录 oneNat（设备码授权）**：在 **设置 → oneNat** 点击「一键登录 oneNat」（或在无桌面服务器上执行 `dsh-onenat-auth login`），浏览器确认 8 位设备码即可自动获取只读 `onk-...` API Key，无需手工创建和粘贴密钥。
- **DSH 原生 `@` 提及**：在输入框敲 `@` 选择远程 DSH 子智能体、oneNat 隧道资源（`dsh-web-service` / HTTP / SSH）或本地 SSH 资源池；宿主在 `agent/pre-step` 自动注入实时上下文，未提及任何资源时零 token 开销。
- **端口漂移免疫的子智能体派发**：子智能体绑定稳定 ID（`mappingId` / `appId`），每次派发前实时解析最新公网入口，SSE 流式回传结果，并保持多轮远端会话复用。
- **远端目录与模型实时探测**：支持浏览远端文件目录（`/fs/list`）、拉取远端模型/预设/技能清单，也支持在聊天框用自然语言添加和管理子智能体（`onenat_manage` 工具）。
- **内置 oneNat 客户端托管（可选）**：支持在设置页直接下载 SHA-256 校验的 oneNat 客户端并监管本地隧道进程。

---

## 三项目生态关系（如何配合使用）

`dsh-onenat` 是三项目开源生态中的**消费端 / 调用侧插件**：

```text
                    ┌───────────────────────────────────────────┐
                    │                  oneNat                   │
                    │      https://github.com/toddpan/onenat    │
                    │  • TLS 反向隧道 & 泛域名 HTTPS 中继         │
                    │  • 设备码授权中心（/device）                │
                    │  • 多用户控制台 & 实时资源目录              │
                    │  • 只读 API Key（onk-...）& AI SKILL       │
                    └─────────────▲─────────────────┬───────────┘
                                  │                 │
         1. 发布远程 DSH 节点      │                 │  2. 发现与调用资源
            （设备码 / CLI 绑定）   │                 │     （一键登录 / onk- 密钥）
                                  │                 ▼
     ┌────────────────────────────┴─┐    ┌────────────────────────────────┐
     │       dsh-web-service        │    │    dsh-onenat  （本仓库）       │
     │ github.com/toddpan/dsh-webapi│    │ github.com/toddpan/dsh-onenat  │
     │  • 安装在被控 / 服务器 DSH 上 │◄───│  • 安装在你日常使用的 DSH 上    │
     │  • 将 DSH 开放为 REST / SSE / │    │  • 对话框原生 @子智能体 / @资源 │
     │    OpenAI API + 图形配置页    │    │  • 实时解析入口，派发远程任务    │
     │  • 内置 oneNat 公网中继       │    │    与调用远程 SSH/HTTP 资源      │
     └──────────────────────────────┘    └────────────────────────────────┘
```

| 项目 | 定位与职责 | 开源仓库 |
|---|---|---|
| **oneNat** | 可自建的内网穿透服务端、公网 HTTPS 中继、设备授权中心与资源目录 | [toddpan/onenat](https://github.com/toddpan/onenat) |
| **dsh-web-service** (`dsh-webapi`) | DSH 插件：将远端/服务器上的 DSH 暴露为 REST / SSE / OpenAI 兼容 API，并一键发布到 oneNat | [toddpan/dsh-webapi](https://github.com/toddpan/dsh-webapi) |
| **dsh-onenat** *(当前项目)* | DSH 插件：连接 oneNat，在你本地 DSH 原生聊天框中直接 `@` 远程 DSH 子智能体与资源 | [toddpan/dsh-onenat](https://github.com/toddpan/dsh-onenat) |

---

## 安装

需要 DSH `>= 0.1.5-rc.1`。仓库已随包分发预构建的 `lib/`，无需本地编译。

### DSH Desktop 桌面版
1. 打开 **设置 → 插件 → 安装插件**；
2. 输入 `dsh-onenat`（npm）或 `https://github.com/toddpan/dsh-onenat`；
3. 装完后**完全退出并重开 DSH Desktop**，让 Host 半边与浏览器半边同步激活。

### DSH Web / CLI Profile
```bash
# 从 npm 安装（推荐）
dsh plugin --profile web add dsh-onenat

# 或从 GitHub 直接安装
dsh plugin --profile web add https://github.com/toddpan/dsh-onenat
```

> **若遇到 `ERR_PNPM_IGNORED_BUILDS`**：`ssh2` 包含可选原生加速构建脚本，按提示允许 `ssh2` / `cpu-features` 构建脚本即可（也可禁用，连接测试将自动降级为纯 JS / TCP 探测）。

---

## 快速上手

### 1. 一键登录 oneNat

#### 桌面端 / Web 设置页
1. 打开 **设置 → oneNat**；
2. 填写 [oneNat](https://github.com/toddpan/onenat) 服务地址（默认 `https://natpass.yikaihui.com`）；
3. 点击 **⚡ 一键登录 oneNat**，打开浏览器授权链接并确认 8 位设备码（`XXXX-XXXX`）；
4. 确认后自动获取只读 `onk-...` API Key 并落盘，立即同步账号下所有 `dsh-web-service`、HTTP 与 SSH 资源。

*（如需手工填写已有密钥，可展开页面下方的「手动配置 API Key」。）*

#### 无桌面服务器终端 CLI（`dsh-onenat-auth`）
```bash
# 设备码登录（自动将只读密钥保存到 ~/.dsh/dsh-onenat/store.json）
dsh-onenat-auth login --url https://natpass.yikaihui.com

# 查看连接状态 / 退出登录
dsh-onenat-auth status
dsh-onenat-auth logout
```

---

### 2. 添加远程 DSH 子智能体并使用 `@`

1. 在 **设置 → oneNat** 中点击添加子智能体，从下拉列表中直接选择已发现的 `dsh-web-service` 节点（保存稳定 `mappingId` / `appId`，端口变动也不失效）；
2. 插件会自动拉取远端 DSH 的实时 **模型列表**、**模式预设**、**技能清单**，并支持点击 **浏览远端…** 直接选择远端工作目录；
3. 点击 **探测（Ping）** 验证连通性；
4. 回到 DSH 对话框敲 **`@`**：
   - **`@子智能体`**：模型通过 `onenat_agent` 工具将自包含任务派发给远端 DSH（支持前/后台运行与多轮会话续聊）；
   - **`@oneNat 资源`**（HTTP / SSH / DSH）：自动注入实时入口、凭证自取指引与技能加载说明；
   - **`@本地 SSH 资源`**：使用本地 SSH 资源池中的主机执行命令。

也可以直接在聊天框里用自然语言说「帮我添加一个绑定某节点的子智能体」，模型会调用 `onenat_manage` 自动完成探测、创建与验证。

---

## 模型工具列表

| 工具名 | 用途 |
|---|---|
| `onenat_agent` | 派发任务给远程 DSH 子智能体（支持 `agent`、`task`、`resources`、`new_session`、`run_in_background`） |
| `onenat_manage` | 程序化管理子智能体、oneNat 设置、远端探测/模型/预设与本地 SSH 资源池 |
| `onenat_resource` | 实时查询资源目录入口与技能（`list` / `resolve` / `skills` / `candidates`） |
| `onenat_ssh` | 在本地 SSH 资源池主机上测连通或执行命令 |

---

## 插件配置（`cordis.patch.yml`）

| 字段 | 默认值 | 说明 |
|---|---|---|
| `pathPrefix` | `/dsh-onenat` | 本地管理 API 路由前缀 |
| `storagePath` | `~/.dsh/dsh-onenat/store.json` | 持久化配置文件路径 |
| `onenatBaseUrl` | `https://natpass.yikaihui.com` | oneNat 服务地址（以设置页保存值为准） |
| `onenatApiKey` | `''` | 只读 oneNat API Key（`onk-...`） |
| `autoRefreshMs` | `60000` | 资源目录自动刷新间隔（毫秒） |
| `engineRepo` | `toddpan/onenat` | 本地托管 oneNat 客户端的 GitHub 发行仓库 |
| `engineAutoStart` | `true` | 启动时自动拉起已安装的本地 oneNat 客户端 |

---

## 管理 API（前缀 `/dsh-onenat`）

```text
GET  /api/settings                     POST /api/settings
POST /api/onenat/connect/start         GET  /api/onenat/connect/poll
POST /api/onenat/connect/cancel        POST /api/onenat/logout
GET  /api/resources[?refresh=1]        GET  /api/candidates?q=
GET  /api/agents                       POST /api/agents
DELETE /api/agents/:id                 POST /api/agents/:id/ping
GET  /api/agents/:id/models|presets|preview
DELETE /api/agents/:id/session
GET|POST /api/ssh                      DELETE /api/ssh/:id
POST /api/ssh/:id/test|exec
GET  /api/engine/status|logs|job       POST /api/engine/install|start|stop|restart|configure
```

---

## 安全与信任边界

- **最小只读权限**：一键登录向 oneNat 请求 `scope: "api_key"`，仅签发只读 `onk-...` 密钥，无法在 oneNat 创建、修改或删除任何隧道。
- **凭证自取隔离**：对 oneNat 远端资源默认采用 `self-fetch` 策略，提示词中仅给出实时入口与取凭证指引，不直接落盘明文密码。
- **稳定 ID 绑定**：子智能体仅存储稳定 ID，派发前强刷解析实时地址。
- **客户端完整性校验**：本地托管下载的 oneNat 客户端均经 SHA-256 `checksums.txt` 校验，托管配置以 `0600` 权限写入。

---

## 本地开发与验证

```bash
git clone https://github.com/toddpan/dsh-onenat && cd dsh-onenat
npm run build                        # tsc（Host）+ tsdown（Client）+ 导入检查
node scripts/verify-resource-directory.mjs
```

## 开源许可证

[BSD-3-Clause](LICENSE)
