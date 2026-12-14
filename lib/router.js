/**
 * dsh-onenat - 管理 API（设置页 UI 专用）
 *
 * 只在 DSH 本地 GUI 后面服务：设置页与模型工具共用同一份存储与服务。
 * 前缀：<pathPrefix>/api/*
 */
import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { DshClient } from './remote-client.js';
import { SshInputError, execOnSshResource, maskSshResource, newSshResourceId, normalizeSshResource, testSshResource, } from './ssh-resources.js';
/** 探测用合成子智能体 ID（resolve 只读 dshRef/apiKey，不落库、不参与 @ 候选） */
const PROBE_AGENT_ID = '__probe__';
/** 表单输入错误：携带 HTTP 状态码，由 dispatch 的统一 catch 转为 { ok:false, error } */
class InputError extends Error {
    statusCode;
    constructor(message, statusCode = 400) {
        super(message);
        this.statusCode = statusCode;
    }
}
const DEFAULT_ONENAT_BASE_URL = 'https://natpass.yikaihui.com';
function normalizeOnenatUrl(raw) {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '') || DEFAULT_ONENAT_BASE_URL;
    let url;
    try {
        url = new URL(trimmed);
    }
    catch {
        throw new InputError('oneNat 服务地址格式无效，例如 https://natpass.yikaihui.com');
    }
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) {
        throw new InputError('oneNat 服务地址必须使用 HTTPS（本机测试允许 http://127.0.0.1）');
    }
    if (url.username || url.password || url.search || url.hash) {
        throw new InputError('oneNat 服务地址不能包含账号、查询参数或片段');
    }
    return url.href.replace(/\/+$/, '');
}
export class ManageRouter {
    deps;
    pendingLogin;
    constructor(deps) {
        this.deps = deps;
    }
    sendJson(res, statusCode, data) {
        res.statusCode = statusCode;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(data));
    }
    async parseBody(req) {
        return new Promise((resolve) => {
            let body = '';
            req.on('data', (chunk) => {
                body += chunk;
                if (body.length > 4 * 1024 * 1024)
                    req.destroy();
            });
            req.on('end', () => {
                try {
                    resolve(body ? JSON.parse(body) : {});
                }
                catch {
                    resolve({});
                }
            });
            req.on('error', () => resolve({}));
        });
    }
    /**
     * 表单校验：把 UI 传来的 dshRef 归一化成稳定引用（防注入 / 防脏值）。
     * 只接受三种合法形态，其余一律 undefined（由调用方报 400）。
     */
    normalizeDshRef(raw) {
        if (!raw || typeof raw !== 'object')
            return undefined;
        if (raw.kind === 'mapping' && String(raw.mappingId || '').trim()) {
            return { kind: 'mapping', mappingId: String(raw.mappingId).trim() };
        }
        if (raw.kind === 'app' && String(raw.appId || '').trim()) {
            return { kind: 'app', appId: String(raw.appId).trim() };
        }
        if (raw.kind === 'direct' && String(raw.apiBaseUrl || '').trim()) {
            return { kind: 'direct', apiBaseUrl: String(raw.apiBaseUrl).trim() };
        }
        return undefined;
    }
    /**
     * 用「表单当前值」直接解析远端目标 —— 设置页在**保存之前**就要能拉
     * 远端模型 / 模式预设 / 目录，因此不能依赖已落库的子智能体。
     * 走同一条 AgentResolver（ONENAT 稳定 ID → 当下 baseUrl + 凭证），
     * 只是挂一个不落库的合成 agent。
     */
    async resolveProbeTarget(dshRefRaw, apiKey) {
        const dshRef = this.normalizeDshRef(dshRefRaw);
        if (!dshRef)
            throw new InputError('请先选择 DSH 实体绑定（dshRef 无效）');
        const probe = {
            id: PROBE_AGENT_ID,
            name: PROBE_AGENT_ID,
            dshRef,
            apiKey: apiKey && String(apiKey).trim() ? String(apiKey).trim() : undefined,
            resources: [],
            enabled: true,
            createdAt: 0,
            updatedAt: 0,
        };
        const target = await this.deps.resolver.resolve(probe);
        if (!target.online || !target.baseUrl)
            throw new InputError(target.error || '远端 DSH 节点不可达', 502);
        return target;
    }
    /**
     * 同源检查：浏览器发起的写请求带 Origin，其 host 必须与 Host 一致。
     * 不带 Origin（curl / 脚本 / 非浏览器客户端）一律放行 —— 本地管理面不对外服务。
     * 只用在引擎写接口上：那些接口能落盘客户端凭据，跨源页面不该能触发。
     */
    sameOrigin(req) {
        const origin = req.headers.origin;
        if (!origin || typeof origin !== 'string')
            return true;
        const host = req.headers.host;
        if (!host)
            return true;
        try {
            return new URL(origin).host === host;
        }
        catch {
            return false;
        }
    }
    /** 引擎作业是否仍在跑（安装是全局单任务槽，并发提交要挡在服务端） */
    engineBusy(engine) {
        const job = engine.currentJob();
        if (!job)
            return false;
        return job.phase !== 'done' && job.phase !== 'failed' && job.phase !== 'cancelled';
    }
    /** @returns 是否已处理 */
    async dispatch(req, res, prefix) {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const method = (req.method || 'GET').toUpperCase();
        const path = url.pathname.slice(prefix.length) || '/';
        const { store, directory, resolver, runner, parser, sshStore } = this.deps;
        try {
            if (path === '/api/settings' && method === 'GET') {
                this.sendJson(res, 200, { ok: true, data: { settings: store.getSettings(), storePath: store.path } });
                return true;
            }
            if (path === '/api/settings' && (method === 'POST' || method === 'PATCH')) {
                const body = await this.parseBody(req);
                const settings = store.updateSettings(body || {});
                if (settings.onenat) {
                    directory.configure(settings.onenat.baseUrl, settings.onenat.apiKey);
                    directory.startAutoRefresh(settings.onenat.autoRefreshMs);
                }
                this.sendJson(res, 200, { ok: true, data: settings });
                return true;
            }
            // ---- oneNat 一键设备码登录（scope=api_key，免复制粘贴 onk-） ----
            if (path === '/api/onenat/connect/start' && method === 'POST') {
                if (!this.sameOrigin(req)) {
                    this.sendJson(res, 403, { ok: false, error: '跨源请求被拒绝' });
                    return true;
                }
                const body = await this.parseBody(req);
                const currentUrl = store.getSettings().onenat?.baseUrl || DEFAULT_ONENAT_BASE_URL;
                const baseUrl = normalizeOnenatUrl(body?.baseUrl || currentUrl);
                const host = hostname();
                const clientId = 'dshon-' + createHash('sha256').update(store.path + ':' + host).digest('hex').slice(0, 24);
                const label = String(body?.name || '').trim().slice(0, 64) || `DSH oneNat (${host})`.slice(0, 64);
                let resp;
                try {
                    resp = await fetch(`${baseUrl}/api/device/code`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                        body: JSON.stringify({
                            client_id: clientId,
                            name: label,
                            app_type: 'http-api',
                            scope: 'api_key',
                            allow_credentials: true,
                        }),
                        signal: AbortSignal.timeout(12_000),
                    });
                }
                catch (err) {
                    throw new InputError(`无法连接 oneNat：${err?.message || String(err)}`, 502);
                }
                const data = await resp.json().catch(() => ({}));
                if (!resp.ok || !data.device_code || !data.user_code) {
                    throw new InputError(String(data.error || data.message || `oneNat 返回 HTTP ${resp.status}（请确认服务端已升级支持设备码授权）`), 502);
                }
                const expiresIn = Math.max(60, Math.min(1800, Number(data.expires_in) || 600));
                const intervalSec = Math.max(2, Math.min(15, Number(data.interval) || 3));
                const verificationUri = typeof data.verification_uri === 'string' && data.verification_uri ? data.verification_uri : `${baseUrl}/device`;
                const verificationUriComplete = typeof data.verification_uri_complete === 'string' && data.verification_uri_complete
                    ? data.verification_uri_complete
                    : `${verificationUri}?code=${encodeURIComponent(String(data.user_code))}`;
                this.pendingLogin = {
                    baseUrl,
                    deviceCode: String(data.device_code),
                    userCode: String(data.user_code),
                    verificationUri,
                    verificationUriComplete,
                    expiresAt: Date.now() + expiresIn * 1000,
                    intervalSec,
                };
                const { deviceCode: _omit, ...view } = this.pendingLogin;
                this.sendJson(res, 200, { ok: true, data: view });
                return true;
            }
            if (path === '/api/onenat/connect/poll' && method === 'POST') {
                if (!this.sameOrigin(req)) {
                    this.sendJson(res, 403, { ok: false, error: '跨源请求被拒绝' });
                    return true;
                }
                const pending = this.pendingLogin;
                if (!pending || Date.now() > pending.expiresAt) {
                    this.pendingLogin = undefined;
                    this.sendJson(res, 200, { ok: true, data: { status: 'expired', error: '授权码已过期，请重新点击一键登录' } });
                    return true;
                }
                let resp;
                try {
                    resp = await fetch(`${pending.baseUrl}/api/device/token`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                        body: JSON.stringify({ device_code: pending.deviceCode }),
                        signal: AbortSignal.timeout(10_000),
                    });
                }
                catch {
                    const { deviceCode: _omit, ...view } = pending;
                    this.sendJson(res, 200, { ok: true, data: { status: 'pending', session: view } });
                    return true;
                }
                const data = await resp.json().catch(() => ({}));
                if (data.status === 'authorization_pending' || data.status === 'slow_down') {
                    if (typeof data.interval === 'number' && data.interval >= 2)
                        pending.intervalSec = Math.min(15, data.interval);
                    const { deviceCode: _omit, ...view } = pending;
                    this.sendJson(res, 200, { ok: true, data: { status: 'pending', session: view } });
                    return true;
                }
                if (resp.ok && data.status === 'approved' && typeof data.api_key === 'string' && data.api_key.startsWith('onk-')) {
                    this.pendingLogin = undefined;
                    const settings = store.updateSettings({ onenat: { ...store.getSettings().onenat, baseUrl: pending.baseUrl, apiKey: data.api_key } });
                    directory.configure(settings.onenat.baseUrl, settings.onenat.apiKey);
                    directory.startAutoRefresh(settings.onenat.autoRefreshMs);
                    await directory.refresh(true).catch(() => { });
                    this.sendJson(res, 200, {
                        ok: true,
                        data: {
                            status: 'connected',
                            owner: typeof data.owner === 'string' ? data.owner : '',
                            allowCredentials: data.allow_credentials !== false,
                            settings,
                        },
                    });
                    return true;
                }
                this.pendingLogin = undefined;
                const status = data.error === 'access_denied' ? 'denied' : 'expired';
                this.sendJson(res, 200, { ok: true, data: { status, error: String(data.message || data.error || '授权未通过，请重试') } });
                return true;
            }
            if (path === '/api/onenat/connect/cancel' && method === 'POST') {
                if (!this.sameOrigin(req)) {
                    this.sendJson(res, 403, { ok: false, error: '跨源请求被拒绝' });
                    return true;
                }
                this.pendingLogin = undefined;
                this.sendJson(res, 200, { ok: true, data: { cancelled: true } });
                return true;
            }
            if (path === '/api/onenat/logout' && method === 'POST') {
                if (!this.sameOrigin(req)) {
                    this.sendJson(res, 403, { ok: false, error: '跨源请求被拒绝' });
                    return true;
                }
                this.pendingLogin = undefined;
                const settings = store.updateSettings({ onenat: { ...store.getSettings().onenat, apiKey: '' } });
                directory.configure(settings.onenat.baseUrl, '');
                this.sendJson(res, 200, { ok: true, data: settings });
                return true;
            }
            // ---- 远端探测（设置页在保存之前就能拉远端选项 / 浏览远端目录） ----
            if (path === '/api/probe/options' && method === 'POST') {
                const body = await this.parseBody(req);
                const target = await this.resolveProbeTarget(body?.dshRef, body?.apiKey);
                const client = new DshClient();
                const [modelResult, presetResult] = await Promise.all([client.getModels(target), client.getPresets(target)]);
                const models = modelResult.models || [];
                const providers = [];
                for (const m of models) {
                    if (m.provider && !providers.includes(m.provider))
                        providers.push(m.provider);
                }
                this.sendJson(res, 200, {
                    ok: true,
                    data: {
                        baseUrl: target.baseUrl,
                        models,
                        providers,
                        presets: presetResult.presets || [],
                        defaultModel: modelResult.defaultModel,
                        modelsError: modelResult.ok ? undefined : modelResult.error,
                        presetsError: presetResult.ok ? undefined : presetResult.error,
                    },
                });
                return true;
            }
            if (path === '/api/probe/skills' && method === 'POST') {
                const body = await this.parseBody(req);
                const target = await this.resolveProbeTarget(body?.dshRef, body?.apiKey);
                const result = await new DshClient().listSkills(target, {
                    cwd: typeof body?.cwd === 'string' && body.cwd ? body.cwd : undefined,
                });
                this.sendJson(res, result.ok ? 200 : 502, result.ok
                    ? { ok: true, data: { skills: result.skills.map((s) => ({ name: s.name, description: s.description })) } }
                    : { ok: false, error: result.unsupported ? '远端 dsh-web-service 未安装 /skills 端点（请升级远端服务）' : result.error });
                return true;
            }
            if (path === '/api/probe/fs' && method === 'POST') {
                const body = await this.parseBody(req);
                const target = await this.resolveProbeTarget(body?.dshRef, body?.apiKey);
                const dirPath = typeof body?.path === 'string' && body.path.trim() ? body.path.trim() : undefined;
                const result = await new DshClient().fsList(target, dirPath);
                this.sendJson(res, result.ok ? 200 : 400, result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error });
                return true;
            }
            if (path === '/api/probe/mkdir' && method === 'POST') {
                const body = await this.parseBody(req);
                const target = await this.resolveProbeTarget(body?.dshRef, body?.apiKey);
                const parent = String(body?.path || '').trim();
                const name = String(body?.name || '').trim();
                if (!parent || !name)
                    throw new InputError('缺少目录路径或名称');
                const result = await new DshClient().fsMkdir(target, parent, name);
                this.sendJson(res, result.ok ? 200 : 400, result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error });
                return true;
            }
            if (path === '/api/agents' && method === 'GET') {
                this.sendJson(res, 200, { ok: true, data: store.getAgents() });
                return true;
            }
            if (path === '/api/agents' && method === 'POST') {
                const body = await this.parseBody(req);
                if (!body?.name) {
                    this.sendJson(res, 400, { ok: false, error: '缺少 name' });
                    return true;
                }
                this.sendJson(res, 200, { ok: true, data: store.upsertAgent(body) });
                return true;
            }
            const agentMatch = /^\/api\/agents\/([^/]+)(?:\/([a-z-]+))?$/.exec(path);
            if (agentMatch) {
                const id = decodeURIComponent(agentMatch[1]);
                const sub = agentMatch[2];
                const agent = store.findAgent(id);
                if (!sub && method === 'DELETE') {
                    this.sendJson(res, 200, { ok: true, data: { deleted: store.deleteAgent(agent?.id || id) } });
                    return true;
                }
                if (!agent) {
                    this.sendJson(res, 404, { ok: false, error: '子智能体不存在' });
                    return true;
                }
                if (sub === 'ping' && method === 'POST') {
                    const { target, ping } = await resolver.resolveWithPing(agent);
                    this.sendJson(res, 200, { ok: true, data: { ping, resolved: target } });
                    return true;
                }
                if (sub === 'models' && method === 'GET') {
                    const target = await resolver.resolve(agent);
                    const result = target.online ? await new DshClient().getModels(target) : { ok: false, error: target.error };
                    this.sendJson(res, 200, { ok: true, data: result });
                    return true;
                }
                if (sub === 'presets' && method === 'GET') {
                    const target = await resolver.resolve(agent);
                    const result = target.online ? await new DshClient().getPresets(target) : { ok: false, error: target.error };
                    this.sendJson(res, 200, { ok: true, data: result });
                    return true;
                }
                if (sub === 'preview' && method === 'GET') {
                    await directory.refresh(true).catch(() => { });
                    const composed = await runner.composePrompt(agent, '<任务正文将放在这里>', [], { permission: agent.permission });
                    this.sendJson(res, 200, { ok: true, data: composed });
                    return true;
                }
                if (sub === 'session' && method === 'DELETE') {
                    this.sendJson(res, 200, { ok: true, data: { cleared: store.clearSessionsForAgent(agent.id) } });
                    return true;
                }
            }
            if (path === '/api/resources' && method === 'GET') {
                await directory.refresh(url.searchParams.get('refresh') === '1');
                this.sendJson(res, 200, {
                    ok: true,
                    data: { fetchedAt: directory.current()?.fetchedAt, endpoints: directory.listEndpoints() },
                });
                return true;
            }
            if (path === '/api/candidates' && method === 'GET') {
                this.sendJson(res, 200, { ok: true, data: parser.candidates(url.searchParams.get('q') || '') });
                return true;
            }
            if (path === '/api/debug/parse' && method === 'POST') {
                const body = await this.parseBody(req);
                this.sendJson(res, 200, { ok: true, data: parser.parse(String(body?.text || '')) });
                return true;
            }
            if (path === '/api/ssh' && method === 'GET') {
                this.sendJson(res, 200, { ok: true, data: sshStore.list().map(maskSshResource) });
                return true;
            }
            if (path === '/api/ssh' && method === 'POST') {
                const body = await this.parseBody(req);
                const existing = body?.id ? sshStore.get(String(body.id)) : undefined;
                const normalized = normalizeSshResource(body || {}, existing);
                if (!normalized.id)
                    normalized.id = newSshResourceId();
                this.sendJson(res, 200, { ok: true, data: maskSshResource(sshStore.upsert(normalized)) });
                return true;
            }
            const sshMatch = /^\/api\/ssh\/([^/]+)(?:\/([a-z-]+))?$/.exec(path);
            if (sshMatch) {
                const key = decodeURIComponent(sshMatch[1]);
                const sub = sshMatch[2];
                const resource = sshStore.get(key) || sshStore.getByName(key);
                if (!resource) {
                    this.sendJson(res, 404, { ok: false, error: 'SSH 资源不存在' });
                    return true;
                }
                if (!sub && method === 'GET') {
                    this.sendJson(res, 200, { ok: true, data: resource });
                    return true;
                }
                if (!sub && method === 'DELETE') {
                    this.sendJson(res, 200, { ok: true, data: { deleted: sshStore.delete(resource.id) } });
                    return true;
                }
                if (sub === 'test' && method === 'POST') {
                    const result = await testSshResource(resource, 8000);
                    sshStore.update(resource.id, {
                        lastTestedAt: result.testedAt,
                        lastTestOk: result.ok,
                        lastTestError: result.ok ? undefined : result.error,
                    });
                    this.sendJson(res, 200, { ok: true, data: result });
                    return true;
                }
                if (sub === 'exec' && method === 'POST') {
                    const body = await this.parseBody(req);
                    const command = String(body?.command || '');
                    if (!command.trim()) {
                        this.sendJson(res, 400, { ok: false, error: '缺少 command' });
                        return true;
                    }
                    const result = await execOnSshResource(resource, command, Number(body?.timeoutMs) || 30_000);
                    this.sendJson(res, 200, { ok: true, data: result });
                    return true;
                }
            }
            // ---- oneNat 客户端（隧道代理引擎） ----
            //
            // 这一组接口管的是「本机跑的 oneNat 客户端」：从 GitHub Release 下载、
            // sha256 校验、落位、进程监管，以及用隧道 ID + KEY 换服务端托管配置。
            // 客户端配置里含 auth_token（密钥），所以写操作额外做同源检查。
            if (path.startsWith('/api/engine/')) {
                if (method !== 'GET' && method !== 'HEAD' && !this.sameOrigin(req)) {
                    this.sendJson(res, 403, { ok: false, error: '跨源请求被拒绝' });
                    return true;
                }
                const engine = this.deps.engine;
                if (path === '/api/engine/status' && method === 'GET') {
                    this.sendJson(res, 200, { ok: true, data: await engine.status() });
                    return true;
                }
                if (path === '/api/engine/logs' && method === 'GET') {
                    const raw = Number(url.searchParams.get('limit') || 200);
                    const limit = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 1000) : 200;
                    this.sendJson(res, 200, { ok: true, data: await engine.logs({ limit }) });
                    return true;
                }
                if (path === '/api/engine/job' && method === 'GET') {
                    this.sendJson(res, 200, { ok: true, data: { job: engine.currentJob() } });
                    return true;
                }
                if (path === '/api/engine/install' && method === 'POST') {
                    if (this.engineBusy(engine)) {
                        this.sendJson(res, 409, { ok: false, error: '已有引擎任务在运行，请等待完成或先取消' });
                        return true;
                    }
                    const body = await this.parseBody(req);
                    const version = typeof body?.version === 'string' && body.version.trim() ? body.version.trim() : undefined;
                    this.sendJson(res, 200, { ok: true, data: engine.install({ version, force: body?.force === true }) });
                    return true;
                }
                if (path === '/api/engine/start' && method === 'POST') {
                    const result = await engine.start();
                    this.sendJson(res, result.started ? 200 : 400, result.started ? { ok: true, data: result } : { ok: false, error: result.error || '启动失败' });
                    return true;
                }
                if (path === '/api/engine/stop' && method === 'POST') {
                    const result = await engine.stop();
                    this.sendJson(res, result.stopped ? 200 : 400, result.stopped ? { ok: true, data: result } : { ok: false, error: result.error || '停止失败' });
                    return true;
                }
                if (path === '/api/engine/restart' && method === 'POST') {
                    const result = await engine.restart();
                    this.sendJson(res, result.restarted ? 200 : 400, result.restarted ? { ok: true, data: result } : { ok: false, error: result.error || '重启失败' });
                    return true;
                }
                if (path === '/api/engine/configure' && method === 'POST') {
                    const body = await this.parseBody(req);
                    const result = await engine.configure({
                        baseUrl: String(body?.baseUrl || ''),
                        tunnelId: String(body?.tunnelId || ''),
                        key: String(body?.key || ''),
                    });
                    this.sendJson(res, result.ok ? 200 : 400, result.ok ? { ok: true, data: result } : { ok: false, error: result.error || '配置失败' });
                    return true;
                }
                if (path === '/api/engine/job/cancel' && method === 'POST') {
                    this.sendJson(res, 200, { ok: true, data: { cancelled: engine.cancelJob() } });
                    return true;
                }
            }
        }
        catch (err) {
            if (err instanceof InputError) {
                this.sendJson(res, err.statusCode, { ok: false, error: err.message });
                return true;
            }
            if (err instanceof SshInputError) {
                this.sendJson(res, 400, { ok: false, error: err.message });
                return true;
            }
            this.sendJson(res, 500, { ok: false, error: String(err?.message || err) });
            return true;
        }
        return false;
    }
}
//# sourceMappingURL=router.js.map