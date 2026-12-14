# dsh-onenat

<p align="center">
  <strong>Use <code>@</code> right inside DeepSeek Harness (DSH) native chat to call remote DSH sub-agents and oneNat resources.</strong>
</p>

<p align="center">
  <strong>English</strong> | <a href="README.zh.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/toddpan/dsh-onenat/releases"><img src="https://img.shields.io/github/v/release/toddpan/dsh-onenat?color=blue&label=Release" alt="Release"></a>
  <a href="https://www.npmjs.com/package/dsh-onenat"><img src="https://img.shields.io/npm/v/dsh-onenat?color=cb3837" alt="npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-BSD--3--Clause-green" alt="License"></a>
</p>

---

**dsh-onenat** connects your [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) workspace to **[oneNat](https://github.com/toddpan/onenat)** so you can discover remote `dsh-web-service` nodes, SSH hosts, and HTTP endpoints — and delegate work to remote sub-agents using native `@` mentions right inside DSH's chat composer.

No second chat UI, no copy-pasting tunnel ports, and no manual API key juggling:

- **1-click oneNat Device Login** — click **Sign in with oneNat** in **Settings → oneNat** (or run `dsh-onenat-auth login` on headless servers) to confirm an 8-character code and automatically obtain a scoped read-only oneNat API key (`onk-...`).
- **Native `@` mentions in DSH** — type `@` in the chat input to pick remote DSH sub-agents, oneNat tunnel resources (`dsh-web-service`, HTTP, SSH), or local SSH pool hosts; context is injected automatically in `agent/pre-step` with zero token overhead when unused.
- **Drift-proof remote sub-agent dispatch** — bind sub-agents to stable oneNat IDs (`mappingId` / `appId`); `onenat_agent` resolves the live HTTPS/TCP entry on every call, streams SSE responses, and maintains persistent remote sessions for multi-turn follow-ups.
- **Remote workspace & model inspection** — browse remote directories (`/fs/list`), pull live remote models/presets/skills, and configure sub-agents visually in Settings or via natural language (`onenat_manage`).
- **Built-in oneNat client manager (optional)** — download SHA-256-verified oneNat tunnel client releases and supervise tunnel processes directly from Settings.

---

## Ecosystem: How the 3 Projects Work Together

`dsh-onenat` is the **client / consumer plugin** in a 3-project open-source ecosystem:

```text
                    ┌───────────────────────────────────────────┐
                    │                  oneNat                   │
                    │      https://github.com/toddpan/onenat    │
                    │  • Reverse TLS tunnels & HTTPS subdomains │
                    │  • Device Authorization Flow (/device)    │
                    │  • Multi-user Dashboard & Resource Dir    │
                    │  • Read-only API Keys (onk-...) & SKILLs  │
                    └─────────────▲─────────────────┬───────────┘
                                  │                 │
         1. Publish remote DSH    │                 │  2. Discover & invoke
            (Device Code / CLI)   │                 │     (1-click login / onk- key)
                                  │                 ▼
     ┌────────────────────────────┴─┐    ┌────────────────────────────────┐
     │       dsh-web-service        │    │   dsh-onenat  (this repo)      │
     │ github.com/toddpan/dsh-webapi│    │ github.com/toddpan/dsh-onenat  │
     │  • Runs on target machines   │◄───│  • Runs in your local DSH      │
     │  • Exposes DSH REST / SSE /  │    │  • Native @subagent & @resource│
     │    OpenAI API + Settings UI  │    │    mentions inside DSH chat    │
     │  • Built-in oneNat Relay     │    │  • Calls remote DSH & SSH      │
     └──────────────────────────────┘    └────────────────────────────────┘
```

| Project | Role | Repository |
|---|---|---|
| **oneNat** | Self-hostable reverse-tunnel server, HTTPS relay, device authorization, and resource directory | [toddpan/onenat](https://github.com/toddpan/onenat) |
| **dsh-web-service** (`dsh-webapi`) | DSH plugin that exposes remote/server DSH instances over HTTP (REST / SSE / OpenAI API) and publishes them to oneNat | [toddpan/dsh-webapi](https://github.com/toddpan/dsh-webapi) |
| **dsh-onenat** *(you are here)* | DSH plugin that connects to oneNat and lets you `@` remote DSH sub-agents and resources inside your local DSH chat | [toddpan/dsh-onenat](https://github.com/toddpan/dsh-onenat) |

---

## Install

Requires DSH `>= 0.1.5-rc.1`. Prebuilt `lib/` is included — no local build step required.

### DSH Desktop
1. Open **Settings → Plugins → Install Plugin**.
2. Enter `dsh-onenat` (npm) or `https://github.com/toddpan/dsh-onenat`.
3. Quit and reopen DSH Desktop so both the host and browser halves activate.

### DSH Web / CLI Profile
```bash
# From npm (recommended)
dsh plugin --profile web add dsh-onenat

# Or directly from GitHub
dsh plugin --profile web add https://github.com/toddpan/dsh-onenat
```

> **Note on `ERR_PNPM_IGNORED_BUILDS`:** `ssh2` includes optional native build scripts. Approve `ssh2` / `cpu-features` in pnpm's `allowBuilds` when prompted (or disable them to fall back to pure-JS SSH / TCP probing).

---

## Quick Start

### 1. Connect to oneNat (1-Click Device Login)

#### Desktop / Web UI
1. Open **Settings → oneNat**.
2. Enter your [oneNat](https://github.com/toddpan/onenat) server URL (default: `https://natpass.yikaihui.com`).
3. Click **⚡ One-click Sign in to oneNat**, open the authorization URL in your browser, and confirm the 8-character code (`XXXX-XXXX`).
4. `dsh-onenat` automatically receives a read-only `onk-...` API key, saves it, and syncs all online `dsh-web-service`, HTTP, and SSH endpoints under your account.

*(Prefer manual setup? Expand **Manual API Key** inside Settings to paste an existing `onk-...` key.)*

#### Headless Server CLI (`dsh-onenat-auth`)
```bash
# Interactive device-code login (saves read-only key to ~/.dsh/dsh-onenat/store.json)
dsh-onenat-auth login --url https://natpass.yikaihui.com

# Check current connection / disconnect
dsh-onenat-auth status
dsh-onenat-auth logout
```

---

### 2. Configure Remote DSH Sub-Agents & Use `@`

1. In **Settings → oneNat**, add a **Sub-Agent** and pick any discovered `dsh-web-service` node from the dropdown (bound by stable `mappingId` / `appId`, immune to port/URL changes).
2. `dsh-onenat` automatically fetches live remote **presets**, **models**, **skills**, and lets you **browse remote folders** via `/fs/list`.
3. Click **Ping** to verify connectivity.
4. Back in any DSH chat, type **`@`**:
   - **`@subagent`** — delegates a self-contained task to the remote DSH via `onenat_agent` (foreground or background, multi-turn session reuse).
   - **`@resource`** (oneNat HTTP / SSH / DSH) — injects live endpoint details, self-fetch credential hints, and skill pointers into the current turn.
   - **`@local-ssh`** — uses hosts stored in your local SSH resource pool.

You can also add or manage sub-agents using natural language in chat (powered by the `onenat_manage` tool).

---

## Agent Tools Provided

| Tool | Purpose |
|---|---|
| `onenat_agent` | Dispatch tasks to a remote DSH sub-agent (`agent`, `task`, optional `resources`, `new_session`, `run_in_background`) |
| `onenat_manage` | Manage sub-agents, oneNat settings, remote probes/models/presets, and local SSH pool programmatically |
| `onenat_resource` | Live resource directory lookup (`list` / `resolve` / `skills` / `candidates`) |
| `onenat_ssh` | Test connectivity and run commands on hosts in the local SSH resource pool |

---

## Configuration (`cordis.patch.yml`)

| Field | Default | Description |
|---|---|---|
| `pathPrefix` | `/dsh-onenat` | Local management API prefix |
| `storagePath` | `~/.dsh/dsh-onenat/store.json` | Persistent config & sub-agent store |
| `onenatBaseUrl` | `https://natpass.yikaihui.com` | oneNat server URL (overridden by saved settings) |
| `onenatApiKey` | `''` | Read-only oneNat API Key (`onk-...`) |
| `autoRefreshMs` | `60000` | Resource directory refresh interval (ms) |
| `engineRepo` | `toddpan/onenat` | GitHub repo for managed oneNat client binaries |
| `engineAutoStart` | `true` | Auto-start installed local oneNat tunnel client on launch |

---

## Management API (Prefix `/dsh-onenat`)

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

## Security & Trust Boundaries

- **Read-only oneNat scope**: 1-click device login requests `scope: "api_key"`, minting a strictly read-only `onk-...` token that cannot create, modify, or delete tunnels in oneNat.
- **Self-fetch credential boundary**: For oneNat resources, prompts inject only the live entry and credential-fetch endpoint — never hardcoding plaintext credentials into prompts.
- **Drift-proof binding**: Sub-agents store stable IDs and re-resolve live entries right before dispatch.
- **Verified client binaries**: Managed oneNat client downloads are verified against SHA-256 `checksums.txt`, and tunnel configs are written with `0600` permissions.

---

## Development

```bash
git clone https://github.com/toddpan/dsh-onenat && cd dsh-onenat
npm run build                        # tsc (host) + tsdown (client) + host import check
node scripts/verify-resource-directory.mjs
```

## License

[BSD-3-Clause](LICENSE)
