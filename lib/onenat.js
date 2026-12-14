/**
 * dsh-onenat - ONENAT 资源目录与解析器
 *
 * 唯一实时数据源: GET /api/v1/resources（+ /api/v1/apps 交叉补充）
 * 解析规则对齐 onenat.md（实测语义）:
 *  - online=false 或缺 public_url ⇒ 不可达，不缓存旧端口
 *  - tcp 隧道承载 HTTP（local 指向 web 端口或绑定 http-api 应用）⇒ 合成 baseUrl
 *  - DSH 实体识别: app.type === 'http-api' 且技能清单含 dsh-web-service（双重校验防绑错）
 *  - 公网端口动态: 每次派发前强刷新，绝不变异缓存 URL（D1）
 */
const WEB_PORT_MIN = 3000;
const WEB_PORT_MAX = 9999;
export function cleanBaseUrl(url) {
    return url.replace(/\/+$/, '');
}
function parsePublicUrl(publicUrl) {
    if (!publicUrl)
        return undefined;
    try {
        const url = new URL(publicUrl.trim());
        if (!['tcp:', 'http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password)
            return undefined;
        const port = url.port ? Number(url.port) : undefined;
        // A TCP endpoint needs an allocated PUBLIC port; never substitute its local service port.
        if ((port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) || (url.protocol === 'tcp:' && port === undefined))
            return undefined;
        return {
            proto: url.protocol.slice(0, -1),
            host: url.hostname,
            port,
            origin: `${url.protocol}//${url.host}`,
        };
    }
    catch {
        return undefined;
    }
}
function looksLikeWebPort(local) {
    const m = /:(\d+)$/.exec(local.trim());
    if (!m)
        return false;
    const port = Number(m[1]);
    return port >= WEB_PORT_MIN && port <= WEB_PORT_MAX;
}
function classifyKind(app, local, proto) {
    const type = (app?.type || '').toLowerCase();
    if (type === 'ssh' || /:(\d+)$/.exec(local)?.[1] === '22')
        return 'ssh';
    if (type === 'dsh-web-service' || (type === 'http-api' && app?.skills?.some((s) => /dsh/i.test(s.name))))
        return 'dsh';
    if (type === 'http-api' || proto === 'http' || proto === 'https' || looksLikeWebPort(local))
        return 'http';
    return 'tcp';
}
export class OnenatDirectory {
    baseUrl;
    apiKey;
    log;
    snapshot;
    refreshPromise;
    timer;
    credCache = new Map();
    /**
     * 凭证缓存 TTL。**必须短**：映射实例凭证在 OneNat 后台改完后，本进程缓存最多
     * 只会阻碍这么久（旧实现 10 分钟 ⇒ "设了独立凭证，注入的还是应用默认/旧密码"）。
     * 同时它也是 OneNat 侧 5 次/分限速的保护：30s 内同映射最多取 2 次。
     */
    static CRED_TTL = 30 * 1000;
    /** 失败（403/429）负缓存 TTL：只用来挡连环触发，绝不当成功凭证用 */
    static CRED_NEG_TTL = 15 * 1000;
    constructor(baseUrl, apiKey, log = () => { }) {
        this.baseUrl = baseUrl;
        this.apiKey = apiKey;
        this.log = log;
    }
    configure(baseUrl, apiKey) {
        this.baseUrl = cleanBaseUrl(baseUrl || '');
        this.apiKey = apiKey || '';
        this.snapshot = undefined;
        this.credCache.clear();
    }
    /**
     * 让某映射（或全部）的凭证缓存立即失效。
     * 调用时机：OneNat 侧改过实例凭证后、以及需要"派发必取最新值"的场合。
     */
    invalidateCredential(mappingId) {
        if (mappingId)
            this.credCache.delete(mappingId);
        else
            this.credCache.clear();
    }
    get configured() {
        return Boolean(this.baseUrl && this.apiKey);
    }
    get endpoint() {
        return cleanBaseUrl(this.baseUrl);
    }
    /** 平台 API Key（提示词 [平台接入] 段用；self-fetch 凭证策略需要） */
    get key() {
        return this.apiKey;
    }
    headers(extra) {
        return {
            Authorization: `Bearer ${this.apiKey}`,
            Accept: 'application/json',
            ...extra,
        };
    }
    /** 拉取实时资源快照（并发去重；force 时丢弃缓存） */
    async refresh(force = false) {
        if (!this.configured)
            throw new Error('ONENAT 未配置（baseUrl / apiKey 缺失）');
        if (!force && this.snapshot && Date.now() - this.snapshot.fetchedAt < 15_000) {
            return this.snapshot;
        }
        if (this.refreshPromise)
            return this.refreshPromise;
        this.refreshPromise = this.doFetch()
            .then((snap) => {
            this.snapshot = snap;
            return snap;
        })
            .finally(() => {
            this.refreshPromise = undefined;
        });
        return this.refreshPromise;
    }
    async doFetch() {
        const res = await fetch(`${this.baseUrl}/api/v1/resources`, {
            headers: this.headers(),
            signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            throw new Error(`ONENAT /api/v1/resources HTTP ${res.status}: ${text.slice(0, 200)}`);
        }
        const json = await res.json();
        const tunnels = Array.isArray(json?.tunnels) ? json.tunnels : [];
        return { fetchedAt: Date.now(), baseUrl: this.baseUrl, tunnels };
    }
    current() {
        return this.snapshot;
    }
    /** 解析单个映射为当下公网入口；不可达时返回 online=false 的结果（不抛错，由调用方决定跳过） */
    resolveMapping(mappingId) {
        const snap = this.snapshot;
        if (!snap)
            return undefined;
        for (const t of snap.tunnels) {
            for (const m of t.mappings || []) {
                if (m.id !== mappingId)
                    continue;
                return this.buildEndpoint(t, m, snap.fetchedAt);
            }
        }
        return undefined;
    }
    /** 按应用 ID 反查绑定它的映射（取第一条可达的） */
    resolveApp(appId) {
        const snap = this.snapshot;
        if (!snap)
            return undefined;
        let fallback;
        for (const t of snap.tunnels) {
            for (const m of t.mappings || []) {
                if (m.app?.id !== appId)
                    continue;
                const ep = this.buildEndpoint(t, m, snap.fetchedAt);
                if (ep.online)
                    return ep;
                fallback ??= ep;
            }
        }
        return fallback;
    }
    buildEndpoint(t, m, at) {
        const parsed = parsePublicUrl(m.public_url);
        const app = m.app;
        const online = Boolean(t.online && parsed);
        const kind = classifyKind(app, String(m.local ?? ''), parsed?.proto ?? m.proto);
        const rawAppName = app?.name || m.note || '';
        // 自动为同名或泛称资源（如 "SSH Server"、"DSH"）打上隧道环境前缀，确保全系统资源名唯一直观
        let uniqueName = rawAppName;
        if (t.name) {
            if (!uniqueName) {
                uniqueName = `${t.name}-${kind.toUpperCase()}`;
            }
            else if (uniqueName === 'SSH Server' || uniqueName === 'SSH' || uniqueName === 'DSH' || uniqueName === 'HTTP API') {
                uniqueName = `${t.name}-${uniqueName}`;
            }
        }
        const ep = {
            mappingId: m.id,
            appId: app?.id,
            tunnelId: t.id,
            tunnelName: t.name,
            note: m.note,
            online,
            proto: parsed?.proto ?? m.proto,
            host: parsed?.host || '',
            port: parsed?.port,
            local: String(m.local ?? ''),
            kind,
            // 平台已给出"是否实例级覆盖"标志：接住它，合成时才能区分
            // 实例独立凭证(mapping) 与 继承应用默认(app)；字段缺失时保持 undefined(未知)
            authOverride: m.auth_override === undefined ? undefined : Boolean(m.auth_override),
            appName: uniqueName || rawAppName || `${t.name || 'node'}-${kind}`,
            appType: app?.type,
            appSkills: app?.skills,
            resolvedAt: at,
        };
        if (online && parsed) {
            const webOrigin = parsed.proto === 'http' || parsed.proto === 'https'
                ? parsed.origin
                : kind === 'dsh' || kind === 'http'
                    ? `http://${parsed.host}:${parsed.port}`
                    : undefined;
            // DSH API prefix applies to domain-based HTTPS and TCP forwarding alike.
            if (webOrigin)
                ep.baseUrl = kind === 'dsh' ? `${webOrigin}/api/v1` : webOrigin;
        }
        return ep;
    }
    /** DSH 型映射速览（供 UI 下拉与自动发现） */
    listDshEndpoints() {
        const snap = this.snapshot;
        if (!snap)
            return [];
        const out = [];
        for (const t of snap.tunnels) {
            for (const m of t.mappings || []) {
                const ep = this.buildEndpoint(t, m, snap.fetchedAt);
                if (ep.kind === 'dsh')
                    out.push(ep);
            }
        }
        return out;
    }
    /** 全量资源清单（供资源目录页展示） */
    listEndpoints() {
        const snap = this.snapshot;
        if (!snap)
            return [];
        const out = [];
        for (const t of snap.tunnels) {
            for (const m of t.mappings || []) {
                out.push(this.buildEndpoint(t, m, snap.fetchedAt));
            }
        }
        return out;
    }
    /** 下载应用技能文件全文（url 已自带 key） */
    /**
     * 读取映射实例的有效凭证（映射覆盖优先，回退应用默认）。
     * ONENAT 侧限速 5 次/分 ⇒ 本地缓存，但**成功值与失败值分开计时**：
     * 成功值 30s（保证刚改完凭证就派发也能取到新值），403/429 等失败 15s；
     * 失败值永远不会被当成可用凭证。
     * 返回值带 resolvedFrom（mapping=实例独立 / app=继承应用默认）与 fetchedAt。
     */
    async fetchMappingCredentials(mappingId, force = false) {
        const cached = this.credCache.get(mappingId);
        const ttl = cached?.data.ok ? OnenatDirectory.CRED_TTL : OnenatDirectory.CRED_NEG_TTL;
        if (!force && cached && Date.now() - cached.at < ttl)
            return cached.data;
        try {
            const res = await fetch(`${this.baseUrl}/api/v1/mappings/${encodeURIComponent(mappingId)}/credentials`, {
                headers: this.headers(),
                signal: AbortSignal.timeout(10_000),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                const data = { ok: false, error: json?.error || `HTTP ${res.status}`, fetchedAt: Date.now() };
                // 403/429 属策略性失败：只做短负缓存，避免连环触发限速
                if (res.status === 403 || res.status === 429)
                    this.credCache.set(mappingId, { at: Date.now(), data });
                return data;
            }
            const data = {
                ok: true,
                authType: json?.auth_type || json?.authType,
                username: json?.username,
                password: json?.password,
                apiKey: json?.api_key || json?.apiKey,
                token: json?.token,
                resolvedFrom: json?.resolved_from || json?.resolvedFrom,
                fetchedAt: Date.now(),
            };
            this.credCache.set(mappingId, { at: Date.now(), data });
            return data;
        }
        catch (err) {
            return { ok: false, error: err?.message || '凭证读取失败', fetchedAt: Date.now() };
        }
    }
    /** 对 DSH 端点探活：GET /system/status */
    static async pingDsh(baseUrl, apiKey) {
        try {
            const headers = { Accept: 'application/json' };
            if (apiKey)
                headers.Authorization = `Bearer ${apiKey}`;
            const res = await fetch(`${cleanBaseUrl(baseUrl)}/system/status`, {
                headers,
                signal: AbortSignal.timeout(10_000),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json?.ok)
                return { ok: false, error: json?.error || `HTTP ${res.status}` };
            return { ok: true, name: json.data?.name, version: json.data?.version, providers: json.data?.providers || [] };
        }
        catch (err) {
            return { ok: false, error: err?.message || '连接失败' };
        }
    }
    /** 启动周期刷新（60s 级；派发前另有强刷新） */
    startAutoRefresh(intervalMs) {
        this.stopAutoRefresh();
        const ms = Math.max(15_000, intervalMs || 60_000);
        this.timer = setInterval(() => {
            this.refresh(true).catch((err) => {
                this.log(`[onenat] 自动刷新失败: ${err?.message || err}`);
            });
        }, ms);
        this.refresh(true).catch(() => { });
    }
    stopAutoRefresh() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = undefined;
        }
    }
}
//# sourceMappingURL=onenat.js.map