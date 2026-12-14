#!/usr/bin/env node
/**
 * dsh-onenat-auth — 无桌面服务器场景下为 dsh-onenat 插件执行一键设备码登录的 CLI
 *
 * 用法：
 *   dsh-onenat-auth login  [--server https://natpass.yikaihui.com] [--name 设备名] [--port 3080] [--store ~/.dsh/dsh-onenat/store.json]
 *   dsh-onenat-auth status [--store ~/.dsh/dsh-onenat/store.json]
 *   dsh-onenat-auth logout [--port 3080] [--store ~/.dsh/dsh-onenat/store.json]
 */
import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { WorkStore } from './store.js';
const DEFAULT_URL = 'https://natpass.yikaihui.com';
function parseFlags(argv) {
    const args = argv.slice(2);
    let cmd = '';
    let server;
    let name;
    let port;
    let storePath;
    let json = false;
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (!a.startsWith('-') && !cmd) {
            cmd = a;
            continue;
        }
        if (a === '-h' || a === '--help') {
            cmd = 'help';
            continue;
        }
        if (a === '--json') {
            json = true;
            continue;
        }
        if (a === '-s' || a === '--server') {
            server = args[++i];
            continue;
        }
        if (a.startsWith('--server=')) {
            server = a.slice('--server='.length);
            continue;
        }
        if (a === '-n' || a === '--name') {
            name = args[++i];
            continue;
        }
        if (a.startsWith('--name=')) {
            name = a.slice('--name='.length);
            continue;
        }
        if (a === '-p' || a === '--port') {
            port = Number(args[++i]) || undefined;
            continue;
        }
        if (a.startsWith('--port=')) {
            port = Number(a.slice('--port='.length)) || undefined;
            continue;
        }
        if (a === '--store') {
            storePath = args[++i];
            continue;
        }
        if (a.startsWith('--store=')) {
            storePath = a.slice('--store='.length);
            continue;
        }
    }
    return { cmd: cmd || 'help', server, name, port, storePath, json };
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function probeLocalDshOnenat(port) {
    const ports = port ? [port] : [3080, 31800, 31789];
    for (const p of ports) {
        const base = `http://127.0.0.1:${p}/dsh-onenat`;
        try {
            const r = await fetch(`${base}/api/settings`, { signal: AbortSignal.timeout(2000) });
            if (r.ok)
                return base;
        }
        catch { /* next */ }
    }
    return undefined;
}
async function main() {
    const f = parseFlags(process.argv);
    const store = new WorkStore(f.storePath || undefined);
    if (f.cmd === 'status') {
        const st = store.getSettings().onenat;
        const masked = st.apiKey ? (st.apiKey.length > 12 ? `${st.apiKey.slice(0, 8)}••••${st.apiKey.slice(-4)}` : `${st.apiKey.slice(0, 4)}••••`) : '';
        if (f.json) {
            console.log(JSON.stringify({ configured: Boolean(st.baseUrl && st.apiKey), baseUrl: st.baseUrl, apiKeyMasked: masked, storePath: store.path }, null, 2));
            return;
        }
        console.log(`存储文件 : ${store.path}`);
        console.log(`登录状态 : ${st.apiKey ? `已登录 (${st.baseUrl}, 密钥 ${masked})` : '未登录（运行 dsh-onenat-auth login 完成一键授权）'}`);
        return;
    }
    if (f.cmd === 'logout') {
        const localBase = await probeLocalDshOnenat(f.port);
        if (localBase) {
            await fetch(`${localBase}/api/onenat/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => { });
        }
        store.updateSettings({ onenat: { ...store.getSettings().onenat, apiKey: '' } });
        console.log('✓ 已清除 dsh-onenat 的 oneNat 登录凭据。');
        return;
    }
    if (f.cmd !== 'login') {
        console.log(`dsh-onenat-auth — dsh-onenat 插件终端一键登录工具

用法:
  dsh-onenat-auth login  [--server ${DEFAULT_URL}] [--name 名称] [--port 3080] [--json]
  dsh-onenat-auth status [--json]
  dsh-onenat-auth logout [--port 3080]`);
        return;
    }
    const baseUrl = String(f.server || store.getSettings().onenat?.baseUrl || DEFAULT_URL).trim().replace(/\/+$/, '');
    const host = hostname();
    const label = (f.name || '').trim() || `DSH oneNat (${host})`;
    const clientId = 'dshon-' + createHash('sha256').update(store.path + ':' + host).digest('hex').slice(0, 24);
    const startResp = await fetch(`${baseUrl}/api/device/code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ client_id: clientId, name: label, app_type: 'http-api', scope: 'api_key', allow_credentials: true }),
        signal: AbortSignal.timeout(12_000),
    });
    const startData = await startResp.json().catch(() => ({}));
    if (!startResp.ok || !startData.device_code || !startData.user_code) {
        throw new Error(String(startData.error || `请求授权码失败：HTTP ${startResp.status}`));
    }
    const verifyUrl = String(startData.verification_uri_complete || `${baseUrl}/device?code=${encodeURIComponent(startData.user_code)}`);
    if (f.json) {
        console.log(JSON.stringify({ event: 'device_code', baseUrl, userCode: startData.user_code, verificationUriComplete: verifyUrl }));
    }
    else {
        const line = '─'.repeat(58);
        console.log(`\n┌${line}┐`);
        console.log(`│  dsh-onenat 一键登录 oneNat（scope=api_key）`);
        console.log(`├${line}┤`);
        console.log(`│  服务端   : ${baseUrl}`);
        console.log(`│  授权码   : ${startData.user_code}`);
        console.log(`│  确认链接 : ${verifyUrl}`);
        console.log(`└${line}┘\n`);
        console.log('请在任意电脑或手机浏览器打开上方链接，登录 oneNat 并点击「确认授权连接」...');
    }
    const expiresAt = Date.now() + (Number(startData.expires_in) || 600) * 1000;
    let intervalMs = Math.max(2000, (Number(startData.interval) || 3) * 1000);
    while (Date.now() < expiresAt) {
        await sleep(intervalMs);
        const tokResp = await fetch(`${baseUrl}/api/device/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ device_code: startData.device_code }),
            signal: AbortSignal.timeout(10_000),
        });
        const tokData = await tokResp.json().catch(() => ({}));
        if (tokData.status === 'authorization_pending' || tokData.status === 'slow_down') {
            if (typeof tokData.interval === 'number' && tokData.interval >= 2)
                intervalMs = tokData.interval * 1000;
            continue;
        }
        if (tokResp.ok && tokData.status === 'approved' && typeof tokData.api_key === 'string' && tokData.api_key.startsWith('onk-')) {
            store.updateSettings({ onenat: { ...store.getSettings().onenat, baseUrl, apiKey: tokData.api_key } });
            // 若本机 DSH 正在运行，顺手热刷新运行中的插件实例
            const localBase = await probeLocalDshOnenat(f.port);
            if (localBase) {
                await fetch(`${localBase}/api/settings`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ onenat: { baseUrl, apiKey: tokData.api_key } }),
                }).catch(() => { });
            }
            if (f.json) {
                console.log(JSON.stringify({ event: 'connected', baseUrl, owner: tokData.owner || '', hotReloaded: Boolean(localBase) }));
            }
            else {
                console.log(`\n✓ dsh-onenat 登录成功！（账号: ${tokData.owner || '-'} · 凭证权限: ${tokData.allow_credentials !== false ? '已开启' : '未开启'}）`);
                console.log(`  配置已落盘: ${store.path}${localBase ? '（已热刷新运行中的 DSH）' : ''}`);
            }
            return;
        }
        throw new Error(String(tokData.message || tokData.error || '授权未通过'));
    }
    throw new Error('等待浏览器确认超时');
}
main().catch((err) => {
    console.error('✗', err?.message || String(err));
    process.exit(1);
});
//# sourceMappingURL=cli.js.map