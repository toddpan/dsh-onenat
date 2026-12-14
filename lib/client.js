window.__ModuleLoader__.load({
	id: "dsh-onenat",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		//#region \0rolldown/runtime.js
		var __create = Object.create;
		var __defProp = Object.defineProperty;
		var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
		var __getOwnPropNames = Object.getOwnPropertyNames;
		var __getProtoOf = Object.getPrototypeOf;
		var __hasOwnProp = Object.prototype.hasOwnProperty;
		var __copyProps = (to, from, except, desc) => {
			if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
				key = keys[i];
				if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
					get: ((k) => from[k]).bind(null, key),
					enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
				});
			}
			return to;
		};
		var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", {
			value: mod,
			enumerable: true
		}) : target, mod));
		//#endregion
		let react = require("react");
		react = __toESM(react, 1);
		let react_dom = require("react-dom");
		//#region src/endpoint-entry.ts
		/** Shared by the GUI and model tools: offline/missing entries must not become fake URLs. */
		function endpointEntry(endpoint) {
			if (!endpoint.online) return void 0;
			if (endpoint.baseUrl) return endpoint.baseUrl;
			if (!endpoint.host) return void 0;
			if (endpoint.kind === "ssh") return endpoint.port ? `ssh -p ${endpoint.port} ${endpoint.host}` : void 0;
			if (endpoint.proto === "http" || endpoint.proto === "https") return `${endpoint.proto}://${endpoint.host}${endpoint.port ? `:${endpoint.port}` : ""}`;
			return endpoint.port ? `${endpoint.proto}://${endpoint.host}:${endpoint.port}` : void 0;
		}
		//#endregion
		//#region src/client/index.ts
		/**
		* @dsh-external/dsh-onenat — DSH Web GUI 集成
		*
		* 只有两件事，都在 DSH 原生界面里：
		*   1. `@` 输入触发源（ctx.inputTriggers）：候选 = ONENAT 子智能体 + ONENAT 资源 + 本地 SSH 资源；
		*      选中插入原子胶囊，提交时由本插件的 codec 序列化为 `@[名称](onenat-agent:…)`，
		*      宿主在 agent/pre-step 解析回结构化身份。
		*   2. 设置页 management UI（settings.section）：子智能体 / 资源目录 / 本地 SSH 资源池 的可视化管理。
		*
		* 不注册侧栏入口、不劫持中央列、不内嵌 iframe —— 对话与工具卡全部复用 DSH 原生能力。
		*
		* 视觉约定（v0.2）：
		*  - 颜色一律走 DSH 平台设计令牌（--dsw-alias-*），不再写死浅色兜底；
		*    早期版本用了不存在的令牌名（--dsw-alias-bg-primary 等），深色主题下全部退回
		*    白色兜底 + inherit 文字色 → 输入框白底白字、分隔线刺眼。
		*  - 布局面向「设置面板内容列可能很窄（移动端/窄窗）」设计：不使用横向表格，
		*    改为卡片 + 标签/值两列网格，长路径任意断行，控件按容器宽度自适应换行。
		*/
		const inject = ["slots"];
		/**
		* 静态 bundle 工厂只拿到 require —— 动态插件专属的 `styles` 闭包全局在这里
		* 不存在。自己插 <style>，按平台 data-plugin / data-plugin-css 约定打标
		* （重复加载时按 tagId 去重），返回卸载清理函数。
		*/
		function insertStyles(css) {
			const tagId = `${NS}/client.css`;
			let tag = document.querySelector(`style[data-plugin-css="${tagId}"]`);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = NS;
				tag.dataset.pluginCss = tagId;
				tag.textContent = css;
				document.head.appendChild(tag);
			}
			return () => {
				tag.remove();
			};
		}
		const NS = "dsh-onenat";
		const STATUS = {
			listeners: /* @__PURE__ */ new Set(),
			snapshot: {
				state: "waiting",
				sourceRegistered: false,
				agentCount: 0,
				resourceCount: 0,
				detail: "正在等待 inputTriggers 服务…"
			},
			subscribe(listener) {
				STATUS.listeners.add(listener);
				return () => {
					STATUS.listeners.delete(listener);
				};
			},
			get() {
				return STATUS.snapshot;
			},
			set(patch) {
				STATUS.snapshot = {
					...STATUS.snapshot,
					...patch
				};
				for (const listener of STATUS.listeners) try {
					listener();
				} catch {}
			}
		};
		/**
		* 管理 API 前缀：由 Host 注入到 index.html（插件为普通 bundle，浏览器半边走同源 HTTP）。
		*/
		function apiPrefix() {
			const injected = globalThis.__DSH_ONENAT_oneNat__;
			const prefix = injected && typeof injected.pathPrefix === "string" ? injected.pathPrefix : "/dsh-onenat";
			return String(prefix).replace(/\/+$/, "");
		}
		/** 同源管理 API 调用：统一信封 { ok, data?, error? } */
		async function api(path, init) {
			const response = await globalThis.fetch(`${apiPrefix()}${path}`, {
				method: init?.method || "GET",
				...init?.body === void 0 ? {} : {
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(init.body)
				}
			});
			const payload = await response.json().catch(() => ({}));
			if (!response.ok || payload?.ok === false) throw new Error(String(payload?.error || `HTTP ${response.status}`));
			return payload?.data;
		}
		function createMentionSource(log, onCounts) {
			/** 最近一次候选快照：warm/candidates 写入，lexicon/onPick 同步读取 */
			let snapshot = [];
			let lexicon;
			const listeners = /* @__PURE__ */ new Set();
			const publish = (rows) => {
				snapshot = rows;
				lexicon = rows.length > 0 ? rows.map((r) => r.name) : void 0;
				onCounts?.({
					agentCount: rows.filter((r) => r.kind === "agent").length,
					resourceCount: rows.filter((r) => r.kind === "resource").length
				});
				for (const listener of listeners) try {
					listener();
				} catch {}
			};
			const hostCandidates = async (query) => {
				const rows = await api(`/api/candidates?q=${encodeURIComponent(query)}`);
				return Array.isArray(rows) ? rows : [];
			};
			const source = {
				trigger: "@",
				name: "onenat",
				order: 2,
				showGroupTitle: false,
				async candidates(_session, req) {
					const query = String(req?.query ?? "");
					try {
						if (query === "" && snapshot.length > 0) return rows(snapshot);
						const rowsNow = await hostCandidates(query);
						if (query === "") publish(rowsNow);
						return rows(rowsNow);
					} catch (err) {
						log(`候选拉取失败：${err?.message || err}`);
						STATUS.set({
							state: "error",
							detail: `候选拉取失败：${err?.message || err}`
						});
						return [];
					}
				},
				warm() {
					hostCandidates("").then((rowsNow) => publish(rowsNow)).catch((err) => log(`预热失败：${err?.message || err}`));
				},
				lexicon() {
					return lexicon;
				},
				subscribeLexicon(_session, listener) {
					listeners.add(listener);
					return () => {
						listeners.delete(listener);
					};
				},
				onPick(pick) {
					const uri = String(pick?.candidate?.value || "");
					const name = String(pick?.candidate?.name || "");
					if (!uri) return void 0;
					return { insert: {
						source: "onenat",
						ref: uri,
						label: name,
						clipboardText: `@[${name}](${uri})`
					} };
				},
				codec: {
					clipboardText: (ref) => `@[${labelOf(ref)}](${ref})`,
					serialize: (ref) => Promise.resolve(`@[${labelOf(ref)}](${ref})`)
				}
			};
			const labelOf = (ref) => {
				return snapshot.find((row) => row.uri === ref)?.name || ref.replace(/^onenat-(agent|resource):/, "");
			};
			const rows = (list) => list.map((row) => ({
				name: row.name,
				description: row.description,
				section: row.section,
				value: row.uri,
				icon: "session"
			}));
			return {
				source,
				refresh: () => hostCandidates("").then(publish).catch(() => {})
			};
		}
		/**
		* 全部颜色取自 DSH 平台设计令牌（--dsw-alias-* 在中性蓝浅/深两套主题下都有定义）。
		* 每个 var() 仍带一个兜底值：令牌缺失时至少不出现「白底白字」。
		*/
		const CSS = `
.onm-root { display:flex; flex-direction:column; gap:14px; padding:2px 0 40px; font-size:13px; line-height:1.55;
  color: var(--dsw-alias-label-primary, #1f2328); }
.onm-card { border:1px solid var(--dsw-alias-border-l3, rgba(0,0,0,.12)); border-radius:12px;
  background: var(--dsw-alias-bg-layer-1, transparent); padding:12px 14px; }
.onm-card + .onm-card { margin-top:0; }
.onm-card-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px; }
.onm-card-title { font-size:13.5px; font-weight:600; margin:0; display:flex; align-items:center; gap:8px; }
.onm-muted { color: var(--dsw-alias-label-secondary, #4b5563); font-size:12px; line-height:1.65; }
.onm-sub { font-size:11.5px; font-weight:600; color: var(--dsw-alias-label-secondary, #4b5563); margin:12px 0 2px; }
.onm-divider { height:1px; background: var(--dsw-alias-border-l1, rgba(0,0,0,.06)); margin:10px 0; }
.onm-field { display:flex; flex-direction:column; gap:4px; min-width:0; }
.onm-label { font-size:11.5px; font-weight:500; color: var(--dsw-alias-label-secondary, #4b5563); }
.onm-hint { font-size:11px; color: var(--dsw-alias-label-secondary, #4b5563); line-height:1.6; }
/* minmax(220px)：窄窗一列到底（下拉里的长模型名/预设名不被硬裁），宽窗自动两列 */
.onm-grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:10px 12px; }
.onm-input, .onm-select, .onm-textarea { width:100%; box-sizing:border-box; font:inherit; font-size:12.5px;
  padding:7px 9px; border-radius:8px; outline:none; min-width:0; text-overflow:ellipsis;
  color: var(--dsw-alias-label-primary, #1f2328);
  background: var(--dsw-alias-bg-base, rgba(127,127,127,.06));
  border:1px solid var(--dsw-alias-border-l3, rgba(0,0,0,.14)); }
.onm-textarea { min-height:76px; resize:vertical; font-family:inherit; line-height:1.6; }
.onm-input:focus, .onm-select:focus, .onm-textarea:focus {
  border-color: var(--dsw-alias-state-business-primary, #4176e6);
  box-shadow: 0 0 0 2px var(--dsw-alias-interactive-bg-hover-accent, rgba(65,118,230,.16)); }
.onm-input::placeholder, .onm-textarea::placeholder { color: var(--dsw-alias-label-tertiary, #6b7280); opacity:1; }
.onm-input:disabled, .onm-select:disabled { opacity:.55; cursor:not-allowed; }
.onm-btn { font:inherit; font-size:12px; padding:5px 11px; border-radius:8px; cursor:pointer; white-space:nowrap;
  color: var(--dsw-alias-label-primary, inherit);
  background: var(--dsw-alias-button-elevated-fill, rgba(127,127,127,.08));
  border:1px solid var(--dsw-alias-border-l3, rgba(0,0,0,.14)); }
.onm-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.14)); }
.onm-btn:disabled { opacity:.5; cursor:not-allowed; }
.onm-btn.primary { background: var(--dsw-alias-button-primary-fill, #1f2328); border-color:transparent; font-weight:500;
  color: var(--dsw-alias-label-primary-foreground, #fff); }
.onm-btn.ghost { background:transparent; border-color:transparent;
  color: var(--dsw-alias-label-secondary, #4b5563); }
.onm-btn.ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); }
.onm-btn.danger { color: var(--dsw-alias-state-error-primary, #dc2626); }
.onm-btn.sm { padding:3px 8px; font-size:11.5px; }
.onm-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.onm-spacer { flex:1 1 auto; }
/* 状态胶囊：淡色底 + 同色文字（深/浅两套主题下都能一眼区分启用与停用） */
.onm-tag { display:inline-block; padding:0 7px; border-radius:999px; line-height:18px; vertical-align:middle;
  font-size:11px; white-space:nowrap; max-width:100%; overflow:hidden; text-overflow:ellipsis;
  color: var(--dsw-alias-label-secondary, #4b5563);
  background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08));
  border:1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); }
.onm-tag.ok { color: var(--dsw-alias-state-success-primary, #16a34a);
  background: var(--dsw-alias-state-success-tertiary, rgba(22,163,74,.12)); border-color: currentColor; }
.onm-tag.off { color: var(--dsw-alias-state-error-primary, #dc2626);
  background: var(--dsw-alias-interactive-bg-hover-danger, rgba(220,38,38,.1)); border-color: currentColor; }
.onm-tag.warn { color: var(--dsw-alias-state-warn-primary, #d97706);
  background: var(--dsw-alias-state-warn-tertiary, rgba(217,119,6,.12)); border-color: currentColor; }
.onm-tag.brand { color: var(--dsw-alias-state-business-primary, #4176e6);
  background: var(--dsw-alias-state-business-tertiary, rgba(65,118,230,.12)); border-color: currentColor; }
.onm-list { display:flex; flex-direction:column; gap:8px; margin-top:8px; }
.onm-item { display:flex; flex-direction:column; gap:8px; padding:10px 12px; border-radius:10px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.06));
  border:1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1)); }
.onm-item-head { display:flex; align-items:center; gap:7px; flex-wrap:wrap; }
.onm-item-title { font-size:13px; font-weight:600; }
.onm-meta { display:grid; grid-template-columns: minmax(58px, auto) minmax(0, 1fr); gap:3px 10px; margin:0; font-size:12px; }
.onm-meta dt { color: var(--dsw-alias-label-secondary, #6b7280); }
.onm-meta dd { margin:0; overflow-wrap:anywhere; word-break:break-word; }
.onm-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; }
.onm-actions { display:flex; gap:6px; flex-wrap:wrap; }
.onm-banner { padding:8px 10px; border-radius:8px; font-size:12px; line-height:1.6; overflow-wrap:anywhere; }
.onm-banner.ok { background: var(--dsw-alias-state-success-tertiary, rgba(22,163,74,.12));
  color: var(--dsw-alias-state-success-primary, #15803d); }
.onm-banner.err { background: var(--dsw-alias-interactive-bg-hover-danger, rgba(220,38,38,.1));
  color: var(--dsw-alias-state-error-primary, #b91c1c); }
.onm-banner.info { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08));
  color: var(--dsw-alias-label-secondary, #4b5563); }
.onm-pre { max-height:260px; overflow:auto; border-radius:8px; padding:9px 10px; margin:6px 0 0;
  white-space:pre-wrap; overflow-wrap:anywhere; word-break:break-word;
  background: var(--dsw-alias-markdown-code-block, rgba(127,127,127,.08));
  color: var(--dsw-alias-label-primary, inherit); }
.onm-statusline { display:flex; align-items:center; gap:8px; padding:2px 4px; font-size:11px;
  color: var(--dsw-alias-label-tertiary, #6b7280); }
.onm-statusdot { width:7px; height:7px; border-radius:50%; flex:none; display:inline-block; }
/* 浮层：编辑器 / 远端目录选择器（createPortal 到 body，避免被面板 overflow 裁切） */
.onm-overlay { position:fixed; inset:0; z-index:9200; display:flex; align-items:center; justify-content:center;
  padding:14px; background: var(--dsw-alias-bg-mask-3, rgba(0,0,0,.45)); }
.onm-overlay.on-top { z-index:9300; }
.onm-modal { width:100%; max-width:660px; max-height:88vh; display:flex; flex-direction:column; overflow:hidden;
  background: var(--dsw-alias-bg-layer-3, #fff);
  border:1px solid var(--dsw-alias-border-l3, rgba(0,0,0,.14)); border-radius:14px;
  box-shadow: 0 20px 50px rgba(0,0,0,.35); }
.onm-modal-head { display:flex; align-items:center; gap:8px; padding:12px 14px;
  border-bottom:1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06)); }
.onm-modal-title { font-size:13.5px; font-weight:600; margin:0; }
.onm-modal-body { flex:1 1 auto; min-height:0; padding:12px 14px; overflow:auto;
  display:flex; flex-direction:column; gap:10px; }
.onm-modal-foot { flex:0 0 auto; display:flex; align-items:center; gap:8px; padding:10px 14px;
  padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px));
  border-top:1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06)); }
.onm-modal-head .onm-btn { min-width:32px; min-height:30px; padding:5px 9px; }
/* 远端目录选择器 */
.onm-db-path { display:flex; gap:6px; align-items:center; flex:0 0 auto; }
.onm-db-path .onm-btn { padding:7px 10px; }
.onm-db-list { display:flex; flex-direction:column; gap:3px; padding:4px; border-radius:10px;
  min-height:150px; max-height:46vh; overflow:auto;
  background: var(--dsw-alias-bg-base, rgba(127,127,127,.05));
  border:1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06)); }
.onm-dirrow { display:flex; align-items:center; gap:8px; padding:11px 10px; border-radius:7px; cursor:pointer; font-size:12.5px; }
.onm-dirrow:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); }
.onm-dirrow .nm { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.onm-dirrow .chev { flex:none; color: var(--dsw-alias-label-tertiary, #9ca3af); }
.onm-dirrow.up { color: var(--dsw-alias-state-business-primary, #4176e6); }
.onm-dirrow.is-hidden .nm { opacity:.55; }
.onm-empty { padding:14px 10px; text-align:center; font-size:12px; color: var(--dsw-alias-label-tertiary, #6b7280); }
.onm-chips { display:flex; flex-wrap:wrap; gap:6px; }
.onm-chip { font-size:11.5px; padding:3px 9px; border-radius:999px; cursor:pointer; user-select:none;
  color: var(--dsw-alias-label-secondary, #4b5563);
  border:1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); }
.onm-chip:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); }
.onm-chip.on { background: var(--dsw-alias-state-business-primary, #4176e6); border-color:transparent;
  color: var(--dsw-alias-label-primary-foreground, #fff); }
/* 总览 / 搜索 / 健康状态 */
.onm-hero { display:flex; flex-direction:column; gap:10px; }
.onm-stats { display:grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap:8px; }
.onm-stat { padding:9px 12px; border-radius:10px; cursor:default;
  background: var(--dsw-alias-bg-layer-1, transparent);
  border:1px solid var(--dsw-alias-border-l3, rgba(0,0,0,.12)); }
.onm-stat .v { font-size:18px; font-weight:600; line-height:1.2; }
.onm-stat .k { font-size:11.5px; color: var(--dsw-alias-label-secondary, #4b5563); }
.onm-stat .v small { font-size:12px; font-weight:400; color: var(--dsw-alias-label-tertiary, #6b7280); }
.onm-tips { margin:0; padding-left:18px; display:flex; flex-direction:column; gap:3px; }
.onm-search { max-width:260px; }
.onm-item-desc { font-size:12px; color: var(--dsw-alias-label-secondary, #4b5563); margin-top:-2px; }
.onm-item.is-off { opacity:.62; }
.onm-health { display:inline-flex; align-items:center; gap:5px; font-size:11px; color: var(--dsw-alias-label-secondary, #4b5563); }
.onm-health .dot { width:7px; height:7px; border-radius:50%; background: var(--dsw-alias-label-tertiary, #9ca3af); }
.onm-health.ok .dot { background: var(--dsw-alias-state-success-primary, #16a34a); }
.onm-health.err .dot { background: var(--dsw-alias-state-error-primary, #dc2626); }
.onm-health.checking .dot { animation: onm-pulse 1s ease-in-out infinite; }
@keyframes onm-pulse { 0%,100% { opacity:.25 } 50% { opacity:1 } }
@media (prefers-reduced-motion: reduce) { .onm-health.checking .dot { animation:none; } }
.onm-linkbtn { font:inherit; font-size:11.5px; background:none; border:none; padding:0; cursor:pointer;
  color: var(--dsw-alias-state-business-primary, #4176e6); }
.onm-linkbtn:hover { text-decoration:underline; }
/* 引擎安装进度条：percent 未知时走不定态动画（和 dsh-feyagate 的作业进度语义一致） */
.onm-progress { height:6px; border-radius:999px; overflow:hidden;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.18)); }
.onm-progress > i { display:block; height:100%; background: var(--dsw-alias-state-business-primary, #4176e6);
  transition: width .2s ease; }
.onm-progress.indeterminate > i { width:35%; animation: onm-slide 1.1s ease-in-out infinite; }
@keyframes onm-slide { 0% { margin-left:-35% } 100% { margin-left:100% } }
@media (prefers-reduced-motion: reduce) { .onm-progress.indeterminate > i { animation:none; width:100%; opacity:.5; } }
/* 引擎日志：等宽字体 + 预换行，避免长行把卡片撑破 */
.onm-logbox { max-height:220px; overflow:auto; padding:8px 10px; border-radius:8px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08));
  font-family: var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size:11.5px; line-height:1.6; white-space:pre-wrap; overflow-wrap:anywhere; }
@media (max-width:560px) {
  .onm-overlay { padding:0; align-items:stretch; }
  .onm-modal { max-width:none; max-height:none; height:100%; border-radius:0; border:none; }
  .onm-db-list { max-height:none; flex:1 1 auto; }
}
`;
		function useAsync(fn, deps, initial) {
			const [value, setValue] = react.default.useState(initial);
			const [loading, setLoading] = react.default.useState(false);
			const [error, setError] = react.default.useState(void 0);
			const reload = react.default.useCallback(() => {
				setLoading(true);
				setError(void 0);
				fn().then((result) => setValue(result)).catch((err) => setError(String(err?.message || err))).finally(() => setLoading(false));
			}, deps);
			react.default.useEffect(() => {
				reload();
			}, [reload]);
			return {
				value,
				loading,
				error,
				reload,
				setValue
			};
		}
		/**
		* 管理 API 客户端：每个函数对应 router.ts 的一条路由，避免在 UI 里拼路径。
		*/
		const consoleApi = {
			settingsGet: () => api("/api/settings"),
			settingsSave: (patch) => api("/api/settings", {
				method: "POST",
				body: patch
			}),
			onenatConnectStart: (body) => api("/api/onenat/connect/start", {
				method: "POST",
				body
			}),
			onenatConnectPoll: () => api("/api/onenat/connect/poll", {
				method: "POST",
				body: {}
			}),
			onenatConnectCancel: () => api("/api/onenat/connect/cancel", {
				method: "POST",
				body: {}
			}),
			onenatLogout: () => api("/api/onenat/logout", {
				method: "POST",
				body: {}
			}),
			agentsList: () => api("/api/agents"),
			agentsSave: (agent) => api("/api/agents", {
				method: "POST",
				body: agent
			}),
			agentsDelete: (id) => api(`/api/agents/${encodeURIComponent(id)}`, { method: "DELETE" }),
			agentsPing: (key) => api(`/api/agents/${encodeURIComponent(key)}/ping`, { method: "POST" }),
			agentsPreview: (key) => api(`/api/agents/${encodeURIComponent(key)}/preview`),
			/** 保存前也能用的远端探测（吃表单里的 dshRef/apiKey） */
			probeOptions: (body) => api("/api/probe/options", {
				method: "POST",
				body
			}),
			probeSkills: (body) => api("/api/probe/skills", {
				method: "POST",
				body
			}),
			probeFs: (body) => api("/api/probe/fs", {
				method: "POST",
				body
			}),
			probeMkdir: (body) => api("/api/probe/mkdir", {
				method: "POST",
				body
			}),
			resources: (refresh) => api(`/api/resources${refresh ? "?refresh=1" : ""}`),
			candidates: (query) => api(`/api/candidates?q=${encodeURIComponent(query)}`),
			sshList: () => api("/api/ssh"),
			sshSave: (resource) => api("/api/ssh", {
				method: "POST",
				body: resource
			}),
			sshDelete: (id) => api(`/api/ssh/${encodeURIComponent(id)}`, { method: "DELETE" }),
			sshTest: (id) => api(`/api/ssh/${encodeURIComponent(id)}/test`, { method: "POST" })
		};
		function Field(props) {
			return react.default.createElement("div", { className: "onm-field" }, props.label ? react.default.createElement("span", { className: "onm-label" }, props.label) : null, props.children, props.hint ? react.default.createElement("span", { className: "onm-hint" }, props.hint) : null);
		}
		function TextInput(props) {
			return react.default.createElement("input", {
				type: props.type || "text",
				autoComplete: props.type === "password" ? "off" : void 0,
				className: "onm-input" + (props.mono ? " onm-mono" : ""),
				value: props.value,
				placeholder: props.placeholder,
				disabled: props.disabled,
				inputMode: props.inputMode,
				spellCheck: false,
				onChange: (e) => props.onChange(e.target.value),
				onKeyDown: (e) => {
					if (e.key === "Enter" && props.onEnter) props.onEnter();
				}
			});
		}
		function TextArea(props) {
			return react.default.createElement("textarea", {
				className: "onm-textarea",
				value: props.value,
				placeholder: props.placeholder,
				rows: props.rows,
				onChange: (e) => props.onChange(e.target.value)
			});
		}
		function Select(props) {
			return react.default.createElement("select", {
				className: "onm-select",
				value: props.value,
				disabled: props.disabled,
				onChange: (e) => props.onChange(e.target.value)
			}, props.options.map((o) => react.default.createElement("option", {
				key: o.value,
				value: o.value,
				title: o.title,
				disabled: o.disabled
			}, o.label)));
		}
		function Btn(props) {
			const cls = [
				"onm-btn",
				props.variant,
				props.size
			].filter(Boolean).join(" ");
			return react.default.createElement("button", {
				type: "button",
				title: props.title,
				className: cls,
				disabled: props.disabled,
				onClick: props.onClick
			}, props.children);
		}
		function Tag(props) {
			return react.default.createElement("span", {
				className: "onm-tag" + (props.tone ? " " + props.tone : ""),
				title: props.title
			}, props.children);
		}
		function Banner(props) {
			return react.default.createElement("div", {
				className: "onm-banner " + props.kind,
				role: props.kind === "err" ? "alert" : "status"
			}, props.text);
		}
		/** 成功提示 5 秒后自动消失；错误提示保留到用户下一步操作 */
		function useAutoDismiss(message, clear) {
			react.default.useEffect(() => {
				if (!message || message.kind === "err") return;
				const t = setTimeout(clear, 5e3);
				return () => clearTimeout(t);
			}, [message]);
		}
		function copyText(text) {
			if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
			const ta = document.createElement("textarea");
			ta.value = text;
			document.body.appendChild(ta);
			ta.select();
			document.execCommand("copy");
			ta.remove();
			return Promise.resolve();
		}
		/** 标签 / 值两列网格：长路径只在值列内断行，不会把相邻列挤成竖排 */
		function MetaRow(props) {
			return [react.default.createElement("dt", { key: "k" }, props.label), react.default.createElement("dd", { key: "v" }, props.children)];
		}
		/** 通用浮层（createPortal 到 body） */
		function Overlay(props) {
			const onCloseRef = react.default.useRef(props.onClose);
			onCloseRef.current = props.onClose;
			react.default.useEffect(() => {
				const onKey = (e) => {
					if (e.key !== "Escape") return;
					const layers = document.querySelectorAll(".onm-overlay");
					const topLayer = layers[layers.length - 1];
					if (props.top || layers.length <= 1 || !topLayer?.classList.contains("on-top")) {
						e.stopPropagation();
						onCloseRef.current();
					}
				};
				window.addEventListener("keydown", onKey, true);
				return () => window.removeEventListener("keydown", onKey, true);
			}, [props.top]);
			return (0, react_dom.createPortal)(react.default.createElement("div", {
				className: "onm-overlay" + (props.top ? " on-top" : ""),
				onClick: (e) => {
					if (e.target === e.currentTarget) props.onClose();
				}
			}, react.default.createElement("div", {
				className: "onm-modal",
				onClick: (e) => e.stopPropagation()
			}, react.default.createElement("div", { className: "onm-modal-head" }, react.default.createElement("h3", { className: "onm-modal-title" }, props.title), props.subtitle ? react.default.createElement("span", { className: "onm-muted" }, props.subtitle) : null, react.default.createElement("div", { className: "onm-spacer" }), react.default.createElement(Btn, {
				variant: "ghost",
				size: "sm",
				onClick: props.onClose,
				title: "关闭"
			}, "✕")), react.default.createElement("div", { className: "onm-modal-body" }, props.children), props.footer ? react.default.createElement("div", { className: "onm-modal-foot" }, props.footer) : null)), document.body);
		}
		/**
		* 远端 DSH 目录浏览器：`/api/probe/fs` 直接代理远端 dsh-web-service 的
		* /fs/list（只返回目录行）。选中路径写回工作目录输入框。
		*/
		function DirPicker(props) {
			const [state, setState] = react.default.useState({
				loading: true,
				path: props.initial || "",
				home: "",
				parent: void 0,
				entries: [],
				truncated: false
			});
			const [typed, setTyped] = react.default.useState(props.initial || "");
			const [error, setError] = react.default.useState(void 0);
			const [showHidden, setShowHidden] = react.default.useState(false);
			const [creating, setCreating] = react.default.useState(void 0);
			const [busy, setBusy] = react.default.useState(false);
			const load = (p, allowFallback = true) => {
				setError(void 0);
				setState((s) => ({
					...s,
					loading: true
				}));
				consoleApi.probeFs({
					dshRef: props.dshRef,
					apiKey: props.apiKey,
					path: p || void 0
				}).then((data) => {
					const d = data || {};
					setState({
						loading: false,
						path: d.path || "",
						home: d.home || "",
						parent: d.parent,
						entries: Array.isArray(d.entries) ? d.entries : [],
						truncated: !!d.truncated
					});
					setTyped(d.path && d.path !== d.home ? d.path : "");
				}).catch((err) => {
					if (p && allowFallback) {
						load(void 0, false);
						return;
					}
					setState((s) => ({
						...s,
						loading: false
					}));
					setError(String(err?.message || err));
				});
			};
			react.default.useEffect(() => {
				load(props.initial || void 0);
			}, []);
			const mkdir = () => {
				const name = String(creating || "").trim();
				if (!name) return;
				setBusy(true);
				consoleApi.probeMkdir({
					dshRef: props.dshRef,
					apiKey: props.apiKey,
					path: state.path,
					name
				}).then(() => {
					setCreating(void 0);
					load(state.path);
				}).catch((err) => setError(String(err?.message || err))).finally(() => setBusy(false));
			};
			const entries = (state.entries || []).filter((e) => showHidden || !e.hidden);
			const rows = [];
			if (state.parent) rows.push(react.default.createElement("div", {
				key: "up",
				className: "onm-dirrow up",
				onClick: () => load(state.parent)
			}, react.default.createElement("span", null, "↩"), react.default.createElement("span", { className: "nm" }, "上级目录")));
			for (const e of entries) rows.push(react.default.createElement("div", {
				key: e.path,
				className: "onm-dirrow" + (e.hidden ? " is-hidden" : ""),
				title: e.path,
				onClick: () => load(e.path)
			}, react.default.createElement("span", null, "📁"), react.default.createElement("span", { className: "nm" }, e.name), react.default.createElement("span", { className: "chev" }, "›")));
			if (!state.loading && rows.length === 0 && !error) rows.push(react.default.createElement("div", {
				key: "empty",
				className: "onm-empty"
			}, "此目录下没有子目录"));
			if (state.loading) rows.push(react.default.createElement("div", {
				key: "loading",
				className: "onm-empty"
			}, "加载中…"));
			return react.default.createElement(Overlay, {
				title: "选择远端工作目录",
				subtitle: props.subtitle,
				onClose: props.onClose,
				top: true,
				footer: [react.default.createElement(Btn, {
					key: "cancel",
					onClick: props.onClose
				}, "取消"), react.default.createElement(Btn, {
					key: "pick",
					variant: "primary",
					disabled: !state.path,
					onClick: () => props.onPick(state.path)
				}, "使用此目录")]
			}, react.default.createElement("div", { className: "onm-db-path" }, react.default.createElement(Btn, {
				size: "sm",
				title: "回到远端主目录",
				onClick: () => load()
			}, "🏠"), react.default.createElement(TextInput, {
				value: typed,
				mono: true,
				placeholder: state.home ? `主目录（${state.home}）· 可输入绝对路径回车跳转` : "输入绝对路径后回车跳转",
				onChange: setTyped,
				onEnter: () => {
					if (typed.trim()) load(typed.trim());
				}
			}), react.default.createElement(Btn, {
				size: "sm",
				onClick: () => typed.trim() && load(typed.trim())
			}, "前往")), error ? react.default.createElement(Banner, {
				kind: "err",
				text: "浏览失败：" + error
			}) : null, react.default.createElement("div", { className: "onm-db-list" }, rows), react.default.createElement("div", { className: "onm-row" }, react.default.createElement(Btn, {
				size: "sm",
				disabled: !state.path,
				onClick: () => setCreating(creating === void 0 ? "" : void 0)
			}, "＋ 新建文件夹"), react.default.createElement(Btn, {
				size: "sm",
				variant: "ghost",
				onClick: () => setShowHidden(!showHidden)
			}, showHidden ? "✓ 显示隐藏目录" : "显示隐藏目录"), react.default.createElement("div", { className: "onm-spacer" }), state.truncated ? react.default.createElement("span", { className: "onm-hint" }, "目录过多，仅显示开头部分") : null), creating !== void 0 ? react.default.createElement("div", { className: "onm-row" }, react.default.createElement(TextInput, {
				value: creating,
				placeholder: `在「${String(state.path).split("/").pop() || state.path}」中新建文件夹名`,
				onChange: setCreating,
				onEnter: mkdir
			}), react.default.createElement(Btn, {
				size: "sm",
				variant: "primary",
				disabled: busy || !creating.trim(),
				onClick: mkdir
			}, busy ? "创建中…" : "创建")) : null, react.default.createElement("div", { className: "onm-hint" }, state.path ? `当前：${state.path}` : "尚未进入任何目录"));
		}
		const EMPTY_FORM = {
			id: "",
			name: "",
			refKind: "mapping",
			refValue: "",
			apiBaseUrl: "",
			apiKey: "",
			agentPreset: "",
			provider: "",
			model: "",
			permission: "",
			workDir: "",
			systemPrompt: "",
			description: "",
			skills: "",
			enabled: true
		};
		const PERMISSIONS = [
			{
				value: "",
				label: "远端默认（不指定）"
			},
			{
				value: "read-only",
				label: "read-only · 只读"
			},
			{
				value: "workspace-write",
				label: "workspace-write · 工作区可写"
			},
			{
				value: "danger-full-access",
				label: "danger-full-access · 完全访问"
			}
		];
		function formFromAgent(agent) {
			if (!agent) return { ...EMPTY_FORM };
			return {
				id: agent.id || "",
				name: agent.name || "",
				refKind: agent.dshRef?.kind || "mapping",
				refValue: agent.dshRef?.kind === "app" ? agent.dshRef.appId : agent.dshRef?.kind === "mapping" ? agent.dshRef.mappingId : "",
				apiBaseUrl: agent.dshRef?.kind === "direct" ? agent.dshRef.apiBaseUrl : "",
				apiKey: agent.apiKey || "",
				agentPreset: agent.agentPreset || "",
				provider: agent.provider || "",
				model: agent.model || "",
				permission: agent.permission || "",
				workDir: agent.workDir || "",
				systemPrompt: agent.systemPrompt || "",
				description: agent.description || "",
				skills: (agent.skills || []).join(", "),
				enabled: agent.enabled !== false
			};
		}
		function dshRefOf(form) {
			if (form.refKind === "direct") {
				const url = String(form.apiBaseUrl || "").trim();
				return url ? {
					kind: "direct",
					apiBaseUrl: url
				} : void 0;
			}
			if (!form.refValue) return void 0;
			return form.refKind === "app" ? {
				kind: "app",
				appId: form.refValue
			} : {
				kind: "mapping",
				mappingId: form.refValue
			};
		}
		function AgentEditor(props) {
			const isEdit = Boolean(props.agent?.id);
			const [form, setForm] = react.default.useState(() => formFromAgent(props.agent));
			const [remote, setRemote] = react.default.useState(void 0);
			const [sync, setSync] = react.default.useState({
				state: "idle",
				text: ""
			});
			const [message, setMessage] = react.default.useState(void 0);
			const [busy, setBusy] = react.default.useState(false);
			const [picker, setPicker] = react.default.useState(false);
			const [permCustom, setPermCustom] = react.default.useState(() => Boolean(form.permission) && !PERMISSIONS.some((p) => p.value === form.permission));
			const [skillOptions, setSkillOptions] = react.default.useState(void 0);
			const [skillBusy, setSkillBusy] = react.default.useState(false);
			const set = (patch) => setForm((prev) => ({
				...prev,
				...patch
			}));
			const ref = dshRefOf(form);
			const canProbe = Boolean(ref);
			/** 从远端 DSH 拉「模式预设 / Provider / 模型」——保存前即可拉，靠 dshRef 实时解析 */
			const syncRemote = () => {
				const target = dshRefOf(form);
				if (!target) {
					setSync({
						state: "error",
						text: "请先选择 DSH 实体绑定"
					});
					return;
				}
				setSync({
					state: "loading",
					text: "正在从远端 DSH 拉取模型与模式预设…"
				});
				consoleApi.probeOptions({
					dshRef: target,
					apiKey: form.apiKey || void 0
				}).then((data) => {
					setRemote(data || {});
					const models = Array.isArray(data?.models) ? data.models : [];
					const presets = Array.isArray(data?.presets) ? data.presets : [];
					const patch = {};
					if (!form.model && data?.defaultModel?.model) patch.model = data.defaultModel.model;
					if (!form.provider && data?.defaultModel?.provider) patch.provider = data.defaultModel.provider;
					if (!form.agentPreset && presets.length > 0) {
						const preferred = presets.find((p) => p.isDefault) || presets[0];
						if (preferred?.id) patch.agentPreset = preferred.id;
					}
					if (Object.keys(patch).length > 0) set(patch);
					const notes = [];
					if (data?.modelsError) notes.push("模型接口：" + data.modelsError);
					if (data?.presetsError) notes.push("预设接口：" + data.presetsError);
					setSync({
						state: "ok",
						text: `已同步 ${models.length} 个模型 · ${presets.length} 个模式预设` + (notes.length ? `（${notes.join("；")}）` : "")
					});
				}).catch((err) => {
					setSync({
						state: "error",
						text: "远端选项同步失败：" + String(err?.message || err) + " —— 可手工填写"
					});
				});
			};
			react.default.useEffect(() => {
				if (dshRefOf(form)) syncRemote();
			}, []);
			const firstBind = react.default.useRef(true);
			react.default.useEffect(() => {
				if (firstBind.current) {
					firstBind.current = false;
					return;
				}
				if (!dshRefOf(form)) return;
				setRemote(void 0);
				syncRemote();
			}, [form.refKind, form.refValue]);
			const loadSkills = () => {
				const target = dshRefOf(form);
				if (!target) {
					setMessage({
						kind: "err",
						text: "请先选择 DSH 实体绑定"
					});
					return;
				}
				setSkillBusy(true);
				consoleApi.probeSkills({
					dshRef: target,
					apiKey: form.apiKey || void 0,
					cwd: form.workDir || void 0
				}).then((data) => {
					const skills = Array.isArray(data?.skills) ? data.skills : [];
					setSkillOptions(skills);
					setMessage(skills.length > 0 ? {
						kind: "info",
						text: `远端返回 ${skills.length} 个已装技能，点选即可加入清单。`
					} : {
						kind: "info",
						text: "远端没有返回技能（可能未安装技能或服务端版本较低）。"
					});
				}).catch((err) => setMessage({
					kind: "err",
					text: "技能清单拉取失败：" + String(err?.message || err)
				})).finally(() => setSkillBusy(false));
			};
			const skills = String(form.skills || "").split(",").map((s) => s.trim()).filter(Boolean);
			const toggleSkill = (name) => {
				set({ skills: (skills.includes(name) ? skills.filter((s) => s !== name) : [...skills, name]).join(", ") });
			};
			const save = () => {
				if (!String(form.name || "").trim()) {
					setMessage({
						kind: "err",
						text: "请填写子智能体名称（@ 菜单里显示的名字）"
					});
					return;
				}
				const target = dshRefOf(form);
				if (!target) {
					setMessage({
						kind: "err",
						text: "请选择绑定的 DSH 实体（ONENAT 映射 / 应用）或填写直连地址"
					});
					return;
				}
				setBusy(true);
				consoleApi.agentsSave({
					id: form.id || void 0,
					name: String(form.name).trim(),
					dshRef: target,
					apiKey: form.apiKey || void 0,
					agentPreset: form.agentPreset || void 0,
					permission: form.permission || void 0,
					provider: form.provider || void 0,
					model: form.model || void 0,
					workDir: form.workDir || void 0,
					systemPrompt: form.systemPrompt || void 0,
					description: form.description || void 0,
					skills,
					enabled: form.enabled
				}).then(() => props.onSaved(isEdit ? `已更新「${form.name}」` : `已新增「${form.name}」`)).catch((err) => setMessage({
					kind: "err",
					text: String(err?.message || err)
				})).finally(() => setBusy(false));
			};
			const refOptions = form.refKind === "app" ? props.endpoints.filter((ep) => ep.appId) : form.refKind === "mapping" ? props.endpoints : [];
			const models = Array.isArray(remote?.models) ? remote.models : [];
			const providers = Array.isArray(remote?.providers) ? remote.providers : [];
			const presets = Array.isArray(remote?.presets) ? remote.presets : [];
			const presetOptions = [];
			if (!form.agentPreset) presetOptions.push({
				value: "",
				label: "远端默认"
			});
			for (const p of presets) presetOptions.push({
				value: p.id,
				label: p.name && p.name !== p.id ? `${p.id} · ${p.name}` : p.id,
				title: p.description
			});
			if (form.agentPreset && !presets.some((p) => p.id === form.agentPreset)) presetOptions.unshift({
				value: form.agentPreset,
				label: `${form.agentPreset}（当前）`
			});
			const providerOptions = [{
				value: "",
				label: "远端默认"
			}, ...providers.map((p) => ({
				value: p,
				label: p
			}))];
			if (form.provider && !providers.includes(form.provider)) providerOptions.unshift({
				value: form.provider,
				label: `${form.provider}（当前）`
			});
			const visibleModels = form.provider ? models.filter((m) => m.provider === form.provider) : models;
			const modelOptions = [{
				value: "",
				label: "远端默认模型"
			}];
			for (const m of visibleModels) modelOptions.push({
				value: m.id,
				label: `${m.id}${m.isDefault ? "（远端默认）" : ""}${form.provider ? "" : " · " + m.provider}`,
				title: [
					m.name && m.name !== m.id ? m.name : "",
					m.description || "",
					m.reasoning ? "支持推理" : ""
				].filter(Boolean).join(" · ")
			});
			if (form.model && !visibleModels.some((m) => m.id === form.model)) modelOptions.unshift({
				value: form.model,
				label: `${form.model}（当前）`
			});
			return react.default.createElement(Overlay, {
				title: isEdit ? `编辑子智能体：@${form.name || ""}` : "新增子智能体",
				subtitle: remote?.baseUrl ? `远端 ${remote.baseUrl}` : void 0,
				onClose: props.onClose,
				footer: [
					message ? react.default.createElement("span", {
						key: "msg",
						className: "onm-hint"
					}, message.text) : null,
					react.default.createElement("div", {
						key: "sp",
						className: "onm-spacer"
					}),
					react.default.createElement(Btn, {
						key: "cancel",
						onClick: props.onClose
					}, "取消"),
					react.default.createElement(Btn, {
						key: "save",
						variant: "primary",
						disabled: busy,
						onClick: save
					}, busy ? "保存中…" : isEdit ? "保存修改" : "新增")
				].filter(Boolean)
			}, message ? react.default.createElement(Banner, {
				kind: message.kind,
				text: message.text
			}) : null, react.default.createElement("div", { className: "onm-grid" }, react.default.createElement(Field, {
				label: "@ 名称（唯一、便于指名）",
				children: react.default.createElement(TextInput, {
					value: form.name,
					onChange: (v) => set({ name: v }),
					placeholder: "例如 kb-136-builder"
				})
			}), react.default.createElement(Field, {
				label: "DSH 实体绑定方式",
				children: react.default.createElement(Select, {
					value: form.refKind,
					onChange: (v) => set({
						refKind: v,
						refValue: ""
					}),
					options: [
						{
							value: "mapping",
							label: "ONENAT 映射（mappingId，推荐）"
						},
						{
							value: "app",
							label: "ONENAT 应用（appId）"
						},
						{
							value: "direct",
							label: "直连 URL（兜底）"
						}
					]
				})
			})), form.refKind === "direct" ? react.default.createElement(Field, {
				label: "API Base URL",
				hint: "直连地址绕过 ONENAT 解析，仅在该 DSH 有固定入口时使用。",
				children: react.default.createElement(TextInput, {
					value: form.apiBaseUrl,
					mono: true,
					onChange: (v) => set({ apiBaseUrl: v }),
					placeholder: "http://host:port/api/v1"
				})
			}) : react.default.createElement(Field, {
				label: form.refKind === "app" ? "选择应用" : "选择映射",
				hint: "只存稳定 ID：ONENAT 客户端重连导致端口漂移时无需改配置。",
				children: react.default.createElement(Select, {
					value: form.refValue,
					onChange: (v) => set({ refValue: v }),
					options: [{
						value: "",
						label: "— 请选择 —"
					}, ...refOptions.map((ep) => ({
						value: form.refKind === "app" ? ep.appId : ep.mappingId,
						label: `${ep.appName || ep.note || ep.mappingId} · ${String(ep.kind).toUpperCase()} · ${ep.online ? "在线" : "离线"}`,
						title: endpointEntry(ep) || "离线或公网入口不可用"
					}))]
				})
			}), react.default.createElement(Field, {
				label: "API Key（可选）",
				children: react.default.createElement(TextInput, {
					value: form.apiKey,
					onChange: (v) => set({ apiKey: v }),
					placeholder: "留空则经 ONENAT 映射凭证接口解析"
				})
			}), react.default.createElement("div", { className: "onm-sub" }, "远端运行参数（模式 / 模型 / 工作目录）"), react.default.createElement("div", { className: "onm-row" }, react.default.createElement(Btn, {
				size: "sm",
				disabled: !canProbe || sync.state === "loading",
				onClick: syncRemote
			}, sync.state === "loading" ? "同步中…" : "↻ 从远端 DSH 拉取"), react.default.createElement("span", { className: "onm-hint" }, sync.text || "模式预设、Provider、模型清单与目录，都取自该 DSH 实体当前实际可用的东西。")), react.default.createElement("div", { className: "onm-grid" }, react.default.createElement(Field, {
				label: "模式（agentPreset）",
				hint: presets.length > 0 ? "来自远端 DSH 的 agent preset 清单。" : "远端清单不可用时手工填写。",
				children: presets.length > 0 ? react.default.createElement(Select, {
					value: form.agentPreset,
					onChange: (v) => set({ agentPreset: v }),
					options: presetOptions
				}) : react.default.createElement(TextInput, {
					value: form.agentPreset,
					onChange: (v) => set({ agentPreset: v }),
					placeholder: "cordis"
				})
			}), react.default.createElement(Field, {
				label: "Provider",
				hint: providers.length > 0 ? `${providers.length} 个提供商来自远端。` : "远端清单不可用时手工填写。",
				children: providers.length > 0 ? react.default.createElement(Select, {
					value: form.provider,
					onChange: (v) => set({
						provider: v,
						model: ""
					}),
					options: providerOptions
				}) : react.default.createElement(TextInput, {
					value: form.provider,
					onChange: (v) => set({ provider: v }),
					placeholder: "留空用远端默认"
				})
			}), react.default.createElement(Field, {
				label: "模型",
				hint: models.length > 0 ? `远端共 ${models.length} 个模型${form.provider ? `，当前 Provider ${visibleModels.length} 个` : ""}。` : "远端清单不可用时手工填写。",
				children: models.length > 0 ? react.default.createElement(Select, {
					value: form.model,
					onChange: (v) => set({ model: v }),
					options: modelOptions
				}) : react.default.createElement(TextInput, {
					value: form.model,
					onChange: (v) => set({ model: v }),
					placeholder: "留空用远端默认"
				})
			}), react.default.createElement(Field, {
				label: "运行权限",
				children: react.default.createElement(Select, {
					value: permCustom ? "__custom__" : form.permission,
					onChange: (v) => {
						if (v === "__custom__") {
							setPermCustom(true);
							return;
						}
						setPermCustom(false);
						set({ permission: v });
					},
					options: [...PERMISSIONS, {
						value: "__custom__",
						label: "自定义…"
					}]
				})
			})), permCustom ? react.default.createElement(Field, {
				label: "自定义运行权限",
				children: react.default.createElement(TextInput, {
					value: form.permission,
					onChange: (v) => set({ permission: v }),
					placeholder: "例如 danger-full-access"
				})
			}) : null, react.default.createElement(Field, {
				label: "工作目录（远端绝对路径）",
				hint: "该成员远端会话的 cwd：文件工具根目录、附件落盘处；留空用远端默认。",
				children: react.default.createElement("div", { className: "onm-row" }, react.default.createElement("div", { style: {
					flex: "1 1 200px",
					minWidth: 0
				} }, react.default.createElement(TextInput, {
					value: form.workDir,
					mono: true,
					onChange: (v) => set({ workDir: v }),
					placeholder: "如 /data/panzj/workspace/demo"
				})), react.default.createElement(Btn, {
					disabled: !canProbe,
					title: canProbe ? "浏览远端目录" : "先选择 DSH 实体",
					onClick: () => setPicker(true)
				}, "📁 浏览远端…"))
			}), react.default.createElement("div", { className: "onm-sub" }, "技能与提示词"), react.default.createElement(Field, {
				label: "远端已装技能（逗号分隔，派发时写 /名 手势）",
				hint: "点下方按钮从远端拉当前已装技能清单，点选即可加入。",
				children: react.default.createElement(TextInput, {
					value: form.skills,
					onChange: (v) => set({ skills: v }),
					placeholder: "baidu-netdisk, kb-bugs"
				})
			}), react.default.createElement("div", { className: "onm-row" }, react.default.createElement(Btn, {
				size: "sm",
				disabled: !canProbe || skillBusy,
				onClick: loadSkills
			}, skillBusy ? "拉取中…" : "↻ 拉取远端技能清单"), skillOptions && skillOptions.length > 0 ? react.default.createElement("span", { className: "onm-hint" }, `远端 ${skillOptions.length} 个技能，点选切换`) : null), skillOptions && skillOptions.length > 0 ? react.default.createElement("div", { className: "onm-chips" }, skillOptions.map((s) => react.default.createElement("span", {
				key: s.name,
				className: "onm-chip" + (skills.includes(s.name) ? " on" : ""),
				title: s.description || s.name,
				onClick: () => toggleSkill(s.name)
			}, s.name))) : null, react.default.createElement(Field, {
				label: "一句话说明（@ 菜单副标题）",
				children: react.default.createElement(TextInput, {
					value: form.description,
					onChange: (v) => set({ description: v }),
					placeholder: "例如 负责 KB 后端构建与回归"
				})
			}), react.default.createElement(Field, {
				label: "角色提示词（systemPrompt，派发时置于任务之前）",
				children: react.default.createElement(TextArea, {
					value: form.systemPrompt,
					onChange: (v) => set({ systemPrompt: v }),
					placeholder: "你是……负责……"
				})
			}), react.default.createElement("label", { className: "onm-row" }, react.default.createElement("input", {
				type: "checkbox",
				checked: form.enabled,
				onChange: (e) => set({ enabled: e.target.checked })
			}), react.default.createElement("span", null, "启用（停用后不出现在 @ 菜单）")), picker && ref ? react.default.createElement(DirPicker, {
				dshRef: ref,
				apiKey: form.apiKey || void 0,
				subtitle: form.name || void 0,
				initial: form.workDir || void 0,
				onPick: (path) => {
					set({ workDir: path });
					setPicker(false);
				},
				onClose: () => setPicker(false)
			}) : null);
		}
		function AgentCard(props) {
			const [editing, setEditing] = react.default.useState(void 0);
			const [message, setMessage] = react.default.useState(void 0);
			const [detail, setDetail] = react.default.useState(void 0);
			const [confirmId, setConfirmId] = react.default.useState(void 0);
			const [query, setQuery] = react.default.useState("");
			useAutoDismiss(message, () => setMessage(void 0));
			react.default.useEffect(() => {
				if (!confirmId) return;
				const t = setTimeout(() => setConfirmId(void 0), 4e3);
				return () => clearTimeout(t);
			}, [confirmId]);
			const preview = (agent) => {
				setDetail("[" + agent.name + "] 生成中…");
				consoleApi.agentsPreview(agent.id).then((data) => setDetail("[" + agent.name + "] 派发提示词预览（脱敏）\n\n" + (data?.prompt || ""))).catch((err) => setDetail(String(err?.message || err)));
			};
			const remove = (agent) => {
				if (confirmId !== agent.id) {
					setConfirmId(agent.id);
					return;
				}
				consoleApi.agentsDelete(agent.id).then(() => {
					setConfirmId(void 0);
					setMessage({
						kind: "ok",
						text: "已删除「" + agent.name + "」"
					});
					props.onChanged();
				}).catch((err) => setMessage({
					kind: "err",
					text: String(err?.message || err)
				}));
			};
			const toggle = (agent) => {
				const enabled = agent.enabled === false;
				consoleApi.agentsSave({
					...agent,
					enabled
				}).then(() => {
					setMessage({
						kind: "ok",
						text: (enabled ? "已启用" : "已停用") + "「" + agent.name + "」"
					});
					props.onChanged();
				}).catch((err) => setMessage({
					kind: "err",
					text: String(err?.message || err)
				}));
			};
			const copyMention = (agent) => {
				copyText("@" + agent.name).then(() => setMessage({
					kind: "ok",
					text: "已复制 @" + agent.name + "，粘贴到输入框即可指名派发"
				})).catch(() => setMessage({
					kind: "err",
					text: "复制失败，请手动输入 @" + agent.name
				}));
			};
			const endpointName = (ref) => {
				const id = ref?.kind === "app" ? ref.appId : ref?.mappingId;
				const ep = props.endpoints.find((e) => e.mappingId === id || e.appId === id);
				return ep ? ep.appName || ep.note || void 0 : void 0;
			};
			const refLabel = (agent) => {
				const ref = agent.dshRef || {};
				if (ref.kind === "direct") return ref.apiBaseUrl;
				const name = endpointName(ref);
				const id = ref.kind === "app" ? "应用 " + ref.appId : "映射 " + ref.mappingId;
				return name ? name + "（" + id + "）" : id;
			};
			const q = query.trim().toLowerCase();
			const visible = q ? props.agents.filter((a) => [
				a.name,
				a.description,
				a.model,
				a.provider,
				refLabel(a)
			].some((s) => String(s || "").toLowerCase().includes(q))) : props.agents;
			const healthView = (agent) => {
				const h = props.health[agent.id];
				if (!h) return react.default.createElement("span", {
					className: "onm-health",
					title: "尚未探测"
				}, react.default.createElement("span", { className: "dot" }), "未探测");
				if (h.state === "checking") return react.default.createElement("span", { className: "onm-health checking" }, react.default.createElement("span", { className: "dot" }), "探测中");
				if (h.state === "ok") return react.default.createElement("span", {
					className: "onm-health ok",
					title: h.entry || ""
				}, react.default.createElement("span", { className: "dot" }), "在线" + (h.ms !== void 0 ? " · " + h.ms + "ms" : ""));
				return react.default.createElement("span", {
					className: "onm-health err",
					title: h.error || ""
				}, react.default.createElement("span", { className: "dot" }), "不可达");
			};
			return react.default.createElement("div", { className: "onm-card" }, react.default.createElement("div", { className: "onm-card-head" }, react.default.createElement("h3", { className: "onm-card-title" }, "子智能体", react.default.createElement(Tag, { tone: "brand" }, String(props.agents.length))), react.default.createElement("div", { className: "onm-spacer" }), props.agents.length > 3 ? react.default.createElement("div", { className: "onm-search" }, react.default.createElement(TextInput, {
				value: query,
				onChange: setQuery,
				placeholder: "搜索名称 / 描述 / 模型…"
			})) : null, props.agents.length > 0 ? react.default.createElement(Btn, {
				size: "sm",
				onClick: () => props.agents.forEach((a) => props.onCheck(a)),
				title: "逐个探测所有子智能体的远端入口"
			}, "全部探测") : null, react.default.createElement(Btn, {
				variant: "primary",
				size: "sm",
				onClick: () => setEditing(null)
			}, "＋ 新增")), react.default.createElement("div", { className: "onm-muted" }, "子智能体 = ONENAT 上的一个 DSH 实体（只存稳定 ID，端口漂移免疫）。绑好后在输入框打 @ 就能指名派发。"), message ? react.default.createElement("div", { style: { marginTop: 8 } }, react.default.createElement(Banner, {
				kind: message.kind,
				text: message.text
			})) : null, props.agents.length === 0 ? react.default.createElement("div", { className: "onm-empty" }, react.default.createElement("div", null, "还没有子智能体。"), react.default.createElement("div", { style: { marginTop: 4 } }, "点「＋ 新增」填表创建，或直接在聊天框说「帮我添加一个绑定 XX 的子智能体」。")) : visible.length === 0 ? react.default.createElement("div", { className: "onm-empty" }, "没有匹配「" + query + "」的子智能体") : react.default.createElement("div", { className: "onm-list" }, visible.map((agent) => react.default.createElement("div", {
				key: agent.id,
				className: "onm-item" + (agent.enabled === false ? " is-off" : "")
			}, react.default.createElement("div", { className: "onm-item-head" }, react.default.createElement("span", { className: "onm-item-title" }, "@" + agent.name), agent.enabled === false ? react.default.createElement(Tag, { tone: "off" }, "已停用") : react.default.createElement(Tag, { tone: "ok" }, "启用"), healthView(agent), react.default.createElement("div", { className: "onm-spacer" }), react.default.createElement(Tag, null, agent.model ? (agent.provider ? agent.provider + " / " : "") + agent.model : "远端默认模型")), agent.description ? react.default.createElement("div", { className: "onm-item-desc" }, agent.description) : null, react.default.createElement("dl", { className: "onm-meta" }, react.default.createElement(MetaRow, {
				label: "绑定",
				children: react.default.createElement("span", { className: "onm-mono" }, refLabel(agent))
			}), react.default.createElement(MetaRow, {
				label: "模式",
				children: agent.agentPreset || "cordis"
			}), react.default.createElement(MetaRow, {
				label: "工作目录",
				children: react.default.createElement("span", { className: "onm-mono" }, agent.workDir || "远端默认")
			}), react.default.createElement(MetaRow, {
				label: "技能/资源",
				children: (agent.skills || []).length + " 技能 · " + (agent.resources || []).length + " 资源" + (agent.systemPrompt ? " · 有角色提示词" : "")
			})), react.default.createElement("div", { className: "onm-actions" }, react.default.createElement(Btn, {
				size: "sm",
				onClick: () => setEditing(agent)
			}, "编辑"), react.default.createElement(Btn, {
				size: "sm",
				onClick: () => copyMention(agent),
				title: "复制 @名称 到剪贴板"
			}, "复制 @"), react.default.createElement(Btn, {
				size: "sm",
				onClick: () => props.onCheck(agent),
				disabled: props.health[agent.id]?.state === "checking"
			}, "探测"), react.default.createElement(Btn, {
				size: "sm",
				onClick: () => preview(agent)
			}, "提示词"), react.default.createElement(Btn, {
				size: "sm",
				variant: "ghost",
				onClick: () => toggle(agent)
			}, agent.enabled === false ? "启用" : "停用"), react.default.createElement(Btn, {
				size: "sm",
				variant: "danger",
				onClick: () => remove(agent),
				title: confirmId === agent.id ? "4 秒内再次点击确认删除" : void 0
			}, confirmId === agent.id ? "确认删除？" : "删除")), props.health[agent.id]?.state === "error" ? react.default.createElement(Banner, {
				kind: "err",
				text: "探测失败：" + (props.health[agent.id]?.error || "未知错误")
			}) : null))), detail ? react.default.createElement("div", null, react.default.createElement("div", {
				className: "onm-row",
				style: { marginTop: 10 }
			}, react.default.createElement("span", {
				className: "onm-sub",
				style: { margin: 0 }
			}, "详情"), react.default.createElement("div", { className: "onm-spacer" }), react.default.createElement(Btn, {
				size: "sm",
				variant: "ghost",
				onClick: () => copyText(detail).then(() => setMessage({
					kind: "ok",
					text: "已复制"
				}))
			}, "复制"), react.default.createElement(Btn, {
				size: "sm",
				variant: "ghost",
				onClick: () => setDetail(void 0)
			}, "收起")), react.default.createElement("pre", { className: "onm-pre onm-mono" }, detail)) : null, editing !== void 0 ? react.default.createElement(AgentEditor, {
				agent: editing,
				endpoints: props.endpoints,
				onClose: () => setEditing(void 0),
				onSaved: (text) => {
					setEditing(void 0);
					setMessage({
						kind: "ok",
						text: text + "。输入框 @ 菜单会立即生效。"
					});
					props.onChanged();
				}
			}) : null);
		}
		function ConnectionCard(props) {
			const [baseUrl, setBaseUrl] = react.default.useState(String(props.settings?.onenat?.baseUrl || ""));
			const [apiKey, setApiKey] = react.default.useState(String(props.settings?.onenat?.apiKey || ""));
			const [reuse, setReuse] = react.default.useState(props.settings?.defaults?.reuseSession !== false);
			const [timeoutMs, setTimeoutMs] = react.default.useState(String(props.settings?.defaults?.timeoutMs || 9e5));
			const [message, setMessage] = react.default.useState(void 0);
			const [busy, setBusy] = react.default.useState(false);
			const [open, setOpen] = react.default.useState(false);
			const [showKey, setShowKey] = react.default.useState(false);
			const [showManual, setShowManual] = react.default.useState(false);
			const [pendingAuth, setPendingAuth] = react.default.useState(null);
			const [nowMs, setNowMs] = react.default.useState(Date.now());
			useAutoDismiss(message, () => setMessage(void 0));
			react.default.useEffect(() => {
				if (props.settings && Object.keys(props.settings).length && !(props.settings?.onenat?.baseUrl && props.settings?.onenat?.apiKey)) setOpen(true);
			}, [props.settings]);
			react.default.useEffect(() => {
				setBaseUrl(String(props.settings?.onenat?.baseUrl || "https://natpass.yikaihui.com"));
				setApiKey(String(props.settings?.onenat?.apiKey || ""));
				setReuse(props.settings?.defaults?.reuseSession !== false);
				setTimeoutMs(String(props.settings?.defaults?.timeoutMs || 9e5));
			}, [props.settings]);
			react.default.useEffect(() => {
				if (!pendingAuth) return;
				let stopped = false;
				const tick = setInterval(() => setNowMs(Date.now()), 1e3);
				let pollTimer = null;
				const poll = () => {
					if (stopped) return;
					consoleApi.onenatConnectPoll().then((res) => {
						if (stopped) return;
						if (res?.status === "connected") {
							setPendingAuth(null);
							setMessage({
								kind: "ok",
								text: `已通过一键授权连接 oneNat${res.owner ? `（账号：${res.owner}）` : ""}，资源目录已自动同步。`
							});
							props.onSaved();
							return;
						}
						if (res?.status === "denied" || res?.status === "expired") {
							setPendingAuth(null);
							setMessage({
								kind: "err",
								text: String(res.error || "授权未完成，请重试")
							});
							return;
						}
						const sec = Math.max(2, Number(res?.session?.intervalSec || pendingAuth.intervalSec || 3));
						pollTimer = setTimeout(poll, sec * 1e3);
					}).catch(() => {
						if (!stopped) pollTimer = setTimeout(poll, 3500);
					});
				};
				pollTimer = setTimeout(poll, Math.max(2, pendingAuth.intervalSec || 3) * 1e3);
				return () => {
					stopped = true;
					clearInterval(tick);
					if (pollTimer) clearTimeout(pollTimer);
				};
			}, [pendingAuth]);
			const startQuickLogin = () => {
				setBusy(true);
				setMessage(void 0);
				consoleApi.onenatConnectStart({ baseUrl: baseUrl || "https://natpass.yikaihui.com" }).then((sess) => {
					setPendingAuth(sess);
					setNowMs(Date.now());
					try {
						globalThis.open?.(sess.verificationUriComplete, "_blank", "noopener");
					} catch {}
				}).catch((err) => setMessage({
					kind: "err",
					text: String(err?.message || err)
				})).finally(() => setBusy(false));
			};
			const cancelQuickLogin = () => {
				setPendingAuth(null);
				consoleApi.onenatConnectCancel().catch(() => {});
			};
			const logout = () => {
				setBusy(true);
				consoleApi.onenatLogout().then(() => {
					setApiKey("");
					setPendingAuth(null);
					setMessage({
						kind: "ok",
						text: "已退出 oneNat 登录。"
					});
					props.onSaved();
				}).catch((err) => setMessage({
					kind: "err",
					text: String(err?.message || err)
				})).finally(() => setBusy(false));
			};
			const save = () => {
				setBusy(true);
				consoleApi.settingsSave({
					onenat: {
						baseUrl,
						apiKey
					},
					defaults: {
						reuseSession: reuse,
						timeoutMs: Number(timeoutMs) || 9e5
					}
				}).then(() => {
					setMessage({
						kind: "ok",
						text: "已保存。ONENAT 资源目录将立即按新配置刷新。"
					});
					props.onSaved();
				}).catch((err) => setMessage({
					kind: "err",
					text: String(err?.message || err)
				})).finally(() => setBusy(false));
			};
			const connected = Boolean(baseUrl && apiKey);
			const maskedKey = apiKey ? apiKey.length > 12 ? `${apiKey.slice(0, 8)}••••${apiKey.slice(-4)}` : `${apiKey.slice(0, 4)}••••` : "";
			const remainSec = pendingAuth ? Math.max(0, Math.ceil((pendingAuth.expiresAt - nowMs) / 1e3)) : 0;
			const remainFmt = `${Math.floor(remainSec / 60)}:${String(remainSec % 60).padStart(2, "0")}`;
			return react.default.createElement("div", { className: "onm-card" }, react.default.createElement("div", { className: "onm-card-head" }, react.default.createElement("h3", { className: "onm-card-title" }, "ONENAT 账号连接与派发默认值"), connected ? react.default.createElement("span", { className: "onm-badge ok" }, "已连接") : react.default.createElement("span", { className: "onm-badge warn" }, "未登录"), react.default.createElement("div", { className: "onm-spacer" }), react.default.createElement(Btn, {
				size: "sm",
				variant: "ghost",
				onClick: () => setOpen(!open)
			}, open ? "收起" : "展开")), open ? react.default.createElement("div", { style: {
				display: "flex",
				flexDirection: "column",
				gap: 10
			} }, react.default.createElement("div", { style: {
				padding: "10px 12px",
				borderRadius: 10,
				border: "1px solid var(--dsw-alias-border-subtle, #d0d7de)",
				background: "var(--dsw-alias-bg-subtle, rgba(77,107,254,0.05))",
				display: "flex",
				flexDirection: "column",
				gap: 8
			} }, react.default.createElement("div", {
				className: "onm-row",
				style: {
					alignItems: "center",
					justifyContent: "space-between"
				}
			}, react.default.createElement("div", null, react.default.createElement("div", { style: {
				fontWeight: 600,
				fontSize: 13
			} }, connected ? "已连接 oneNat（自动同步资源与凭证）" : "一键登录 oneNat（免复制 API Key）"), react.default.createElement("div", {
				className: "onm-muted",
				style: { marginTop: 2 }
			}, connected ? `${baseUrl} · 密钥 ${maskedKey}` : "点击按钮生成 8 位授权码，在浏览器确认后自动签发只读 API 密钥并同步 DSH / Web / SSH 资源。")), react.default.createElement("div", { className: "onm-row" }, !pendingAuth ? react.default.createElement(Btn, {
				variant: "primary",
				size: "sm",
				onClick: startQuickLogin,
				disabled: busy
			}, busy ? "请求中…" : connected ? "⚡ 重新一键登录" : "⚡ 一键登录 oneNat") : null, connected ? react.default.createElement(Btn, {
				variant: "ghost",
				size: "sm",
				onClick: logout,
				disabled: busy
			}, "退出登录") : null)), pendingAuth ? react.default.createElement("div", { style: {
				padding: "12px",
				borderRadius: 8,
				border: "1px dashed var(--dsw-alias-border-focus, #4d6bfe)",
				textAlign: "center",
				display: "flex",
				flexDirection: "column",
				gap: 8
			} }, react.default.createElement("div", { className: "onm-muted" }, "请在打开的 oneNat 页面核对下方授权码并点击「确认授权连接」"), react.default.createElement("div", { style: {
				fontFamily: "monospace",
				fontSize: 24,
				fontWeight: 700,
				letterSpacing: 3
			} }, pendingAuth.userCode), react.default.createElement("div", {
				className: "onm-row",
				style: { justifyContent: "center" }
			}, react.default.createElement("a", {
				className: "onm-btn primary sm",
				href: pendingAuth.verificationUriComplete,
				target: "_blank",
				rel: "noopener noreferrer",
				style: { textDecoration: "none" }
			}, "↗ 打开 oneNat 确认页"), react.default.createElement(Btn, {
				size: "sm",
				variant: "ghost",
				onClick: () => {
					try {
						globalThis.navigator?.clipboard?.writeText(pendingAuth.userCode);
						setMessage({
							kind: "ok",
							text: `已复制授权码 ${pendingAuth.userCode}`
						});
					} catch {}
				}
			}, "复制授权码"), react.default.createElement(Btn, {
				size: "sm",
				variant: "ghost",
				onClick: cancelQuickLogin
			}, "取消")), react.default.createElement("div", { className: "onm-muted" }, `等待确认中… 剩余 ${remainFmt}`)) : null), react.default.createElement("div", { className: "onm-row" }, react.default.createElement(Btn, {
				size: "sm",
				variant: "ghost",
				onClick: () => setShowManual(!showManual)
			}, showManual ? "▾ 收起手动配置与高级选项" : "▸ 手动填写服务地址 / API Key 与派发参数")), showManual ? react.default.createElement("div", { style: {
				display: "flex",
				flexDirection: "column",
				gap: 10
			} }, react.default.createElement("div", { className: "onm-grid" }, react.default.createElement(Field, {
				label: "ONENAT 服务地址",
				children: react.default.createElement(TextInput, {
					value: baseUrl,
					mono: true,
					onChange: setBaseUrl,
					placeholder: "https://natpass.yikaihui.com"
				})
			}), react.default.createElement(Field, {
				label: "ONENAT API Key（手动兜底）",
				children: react.default.createElement("div", {
					className: "onm-row",
					style: { flexWrap: "nowrap" }
				}, react.default.createElement("div", { style: {
					flex: "1 1 auto",
					minWidth: 0
				} }, react.default.createElement(TextInput, {
					value: apiKey,
					mono: true,
					type: showKey ? "text" : "password",
					onChange: setApiKey,
					placeholder: "onk-…",
					onEnter: save
				})), react.default.createElement(Btn, {
					size: "sm",
					variant: "ghost",
					onClick: () => setShowKey(!showKey),
					title: showKey ? "隐藏" : "显示"
				}, showKey ? "隐藏" : "显示"))
			}), react.default.createElement(Field, {
				label: "派发超时（秒）",
				hint: "远端子智能体单次任务的最长等待时间",
				children: react.default.createElement(TextInput, {
					value: String(Math.round((Number(timeoutMs) || 9e5) / 1e3)),
					inputMode: "numeric",
					onChange: (v) => setTimeoutMs(String((Number(v.replace(/\D/g, "")) || 0) * 1e3)),
					onEnter: save
				})
			})), react.default.createElement("label", { className: "onm-row" }, react.default.createElement("input", {
				type: "checkbox",
				checked: reuse,
				onChange: (e) => setReuse(e.target.checked)
			}), react.default.createElement("span", null, "同一子智能体在本会话中复用远端会话（多轮续聊）")), react.default.createElement("div", { className: "onm-row" }, react.default.createElement(Btn, {
				variant: "primary",
				onClick: save,
				disabled: busy
			}, busy ? "保存中…" : "保存手动配置"))) : null, message ? react.default.createElement(Banner, {
				kind: message.kind,
				text: message.text
			}) : null) : react.default.createElement("div", { className: "onm-muted" }, connected ? `已连接 ${baseUrl}（密钥 ${maskedKey}）` : "尚未登录 oneNat —— 展开点击「⚡ 一键登录 oneNat」即可自动同步资源。"));
		}
		/** 引擎作业 phase → 中文（与 Host 侧 src/engine/jobs.ts 的 phase 一一对应） */
		const ENGINE_PHASE_WORD = {
			queued: "排队中",
			resolving: "解析发行版",
			downloading: "下载中",
			verifying: "校验中",
			extracting: "解包中",
			installing: "安装中",
			starting: "启动中",
			confirming: "确认中",
			done: "完成",
			failed: "失败",
			cancelled: "已取消"
		};
		/**
		* oneNat 客户端（隧道代理引擎）卡片。
		*
		* 定位：把「装客户端」从人工 `curl | bash` 搬进插件设置页。三个动作域：
		*   ① 发行版 —— 装/升级（从 GitHub Release 下载，sha256 校验）；
		*   ② 进程 —— 启停（插件内子进程监管；DSH 重启后靠 pid 文件接管，不会起第二个）；
		*   ③ 注册 —— 隧道 ID + KEY 换服务端托管配置。
		*
		* 密钥边界：KEY 只在提交那一刻发给 Host，Host 落盘为 0600 的 client.yml，
		* 之后界面只显示掩码 —— 这里永远不缓存明文。
		*/
		function EngineCard(props) {
			const [status, setStatus] = react.default.useState({});
			const [job, setJob] = react.default.useState(null);
			const [logLines, setLogLines] = react.default.useState([]);
			const [showLogs, setShowLogs] = react.default.useState(false);
			const [message, setMessage] = react.default.useState(void 0);
			const [busy, setBusy] = react.default.useState(false);
			const [pollError, setPollError] = react.default.useState("");
			const [now, setNow] = react.default.useState(Date.now());
			const [tunnelId, setTunnelId] = react.default.useState("");
			const [key, setKey] = react.default.useState("");
			const [showKey, setShowKey] = react.default.useState(false);
			const [server, setServer] = react.default.useState(String(props.baseUrl || ""));
			useAutoDismiss(message, () => setMessage(void 0));
			react.default.useEffect(() => {
				setServer(String(props.baseUrl || ""));
			}, [props.baseUrl]);
			const reload = react.default.useCallback(() => {
				api("/api/engine/status").then((data) => setStatus(data || {})).catch(() => {});
			}, []);
			const reloadJob = react.default.useCallback(() => {
				api("/api/engine/job").then((data) => {
					setJob(data?.job || null);
					setPollError("");
					setNow(Date.now());
				}).catch(() => setPollError("暂时无法获取安装进度，正在重试。请勿重复安装；下载可能仍在后台继续。"));
			}, []);
			react.default.useEffect(() => {
				reload();
				reloadJob();
				const timer = setInterval(() => {
					if (typeof document !== "undefined" && document.hidden) return;
					reload();
				}, 2500);
				const jobTimer = setInterval(() => {
					if (typeof document !== "undefined" && document.hidden) return;
					reloadJob();
				}, 900);
				return () => {
					clearInterval(timer);
					clearInterval(jobTimer);
				};
			}, [reload, reloadJob]);
			const reloadLogs = react.default.useCallback(() => {
				api("/api/engine/logs?limit=200").then((data) => setLogLines(Array.isArray(data?.lines) ? data.lines : [])).catch((err) => setMessage({
					kind: "err",
					text: String(err?.message || err)
				}));
			}, []);
			const run = (fn, okText) => {
				setBusy(true);
				fn().then(() => {
					if (okText) setMessage({
						kind: "ok",
						text: okText
					});
					reload();
					reloadJob();
					props.onChanged?.();
				}).catch((err) => setMessage({
					kind: "err",
					text: String(err?.message || err)
				})).finally(() => setBusy(false));
			};
			const install = () => run(async () => {
				setJob(await api("/api/engine/install", {
					method: "POST",
					body: {}
				}));
				setNow(Date.now());
			}, "正在后台下载安装客户端，进度会持续更新。首次下载可能需要几分钟。");
			const start = () => run(() => api("/api/engine/start", { method: "POST" }));
			const stop = () => run(() => api("/api/engine/stop", { method: "POST" }));
			const restart = () => run(() => api("/api/engine/restart", { method: "POST" }));
			const cancelJob = () => run(() => api("/api/engine/job/cancel", { method: "POST" }));
			const applyConfig = () => {
				if (!String(tunnelId || "").trim() || !String(key || "").trim()) {
					setMessage({
						kind: "err",
						text: "请填写隧道 ID 与 KEY"
					});
					return;
				}
				setBusy(true);
				api("/api/engine/configure", {
					method: "POST",
					body: {
						baseUrl: server,
						tunnelId,
						key
					}
				}).then((data) => {
					setMessage({
						kind: "ok",
						text: `客户端配置已写入并落盘为 0600：${data?.masked || "已脱敏"}`
					});
					setKey("");
					reload();
				}).catch((err) => setMessage({
					kind: "err",
					text: String(err?.message || err)
				})).finally(() => setBusy(false));
			};
			const installed = Boolean(status?.installed);
			const running = Boolean(status?.running);
			const configured = Boolean(status?.configured);
			const jobActive = Boolean(job && job.phase !== "done" && job.phase !== "failed" && job.phase !== "cancelled");
			const percent = typeof job?.percent === "number" ? job.percent : null;
			const elapsed = job?.startedAt ? Math.max(0, Math.floor(((job.finishedAt || now) - job.startedAt) / 1e3)) : 0;
			const size = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
			const downloadInfo = job?.phase === "downloading" ? typeof job.bytesDone === "number" ? `已下载 ${size(job.bytesDone)}${job.bytesTotal ? " / " + size(job.bytesTotal) : "（总大小未知）"}${percent !== null ? ` · ${percent}%` : ""}` : "正在连接下载源，等待数据…" : "";
			const progress = jobActive ? react.default.createElement("div", { style: { marginTop: 10 } }, react.default.createElement("div", {
				className: "onm-muted",
				style: {
					fontSize: 12,
					marginBottom: 4
				}
			}, `${ENGINE_PHASE_WORD[String(job?.phase || "")] || String(job?.phase || "")}${job?.message ? " · " + job.message : ""} · 已用时 ${elapsed} 秒`), react.default.createElement("div", {
				className: "onm-muted",
				role: "status",
				"aria-live": "polite",
				style: {
					fontSize: 12,
					marginBottom: 6
				}
			}, downloadInfo || "任务进行中，完成后会自动更新状态。"), react.default.createElement("div", {
				className: "onm-muted",
				style: {
					fontSize: 12,
					marginBottom: 6
				}
			}, "解析发行版 → 下载 → 校验 → 安装 → 启动（已配置时）。可以离开设置页，任务会在后台继续。"), react.default.createElement("div", { className: "onm-progress" + (percent === null ? " indeterminate" : "") }, react.default.createElement("i", { style: percent === null ? void 0 : { width: `${Math.max(0, Math.min(100, percent))}%` } }))) : null;
			return react.default.createElement("div", { className: "onm-card" }, react.default.createElement("div", { className: "onm-card-head" }, react.default.createElement("h3", { className: "onm-card-title" }, "oneNat 客户端（隧道代理）"), react.default.createElement("div", { className: "onm-spacer" }), react.default.createElement(Tag, { tone: installed ? "ok" : "off" }, installed ? "已安装" : "未安装"), react.default.createElement(Tag, { tone: running ? "ok" : "off" }, running ? "运行中" : "已停止"), configured ? react.default.createElement(Tag, { tone: "brand" }, "已注册") : null), react.default.createElement("div", { className: "onm-muted" }, "客户端跑在本机，建立反向隧道，把本机服务经 ONENAT 暴露成公网入口。插件负责下载、校验、落位与进程监管；注册只需隧道 ID 与 KEY。"), status?.version ? react.default.createElement("dl", {
				className: "onm-meta",
				style: { marginTop: 8 }
			}, react.default.createElement(MetaRow, {
				label: "版本",
				children: react.default.createElement("span", { className: "onm-mono" }, status.version)
			}), react.default.createElement(MetaRow, {
				label: "资产",
				children: react.default.createElement("span", { className: "onm-mono" }, status.assetFile || "—")
			}), status.tunnelId ? react.default.createElement(MetaRow, {
				label: "隧道",
				children: react.default.createElement("span", { className: "onm-mono" }, status.tunnelId)
			}) : null, status.tunnelOnline !== void 0 ? react.default.createElement(MetaRow, {
				label: "隧道状态",
				children: react.default.createElement(Tag, { tone: status.tunnelOnline ? "ok" : "off" }, status.tunnelOnline ? "服务端已上线" : "服务端未见")
			}) : null) : null, status?.foreignClientPid && !running ? react.default.createElement("div", { style: { marginTop: 8 } }, react.default.createElement(Banner, {
				kind: "err",
				text: `本机已有一个不是由本插件管理的 oneNat 客户端在运行（pid ${status.foreignClientPid}）。同一条隧道只能有一个客户端在连，所以插件不会重复启动。要改用插件托管：先停掉它托管的系统服务（macOS \`launchctl unload ~/Library/LaunchAgents/com.onenat.client.plist\`，Linux \`sudo systemctl disable --now onenat-client\`）；要继续用外部那个也完全可以，插件其余功能照常可用。`
			})) : null, status?.lastError ? react.default.createElement("div", { style: { marginTop: 8 } }, react.default.createElement(Banner, {
				kind: "err",
				text: status.lastError
			})) : null, progress, pollError ? react.default.createElement(Banner, {
				kind: "err",
				text: pollError
			}) : null, job?.phase === "done" ? react.default.createElement("div", { style: { marginTop: 8 } }, react.default.createElement(Banner, {
				kind: "ok",
				text: job.message || "客户端安装完成。"
			})) : null, job && !jobActive && job.error ? react.default.createElement("div", { style: { marginTop: 8 } }, react.default.createElement(Banner, {
				kind: "err",
				text: job.error
			})) : null, react.default.createElement("div", {
				className: "onm-row",
				style: {
					marginTop: 10,
					flexWrap: "wrap"
				}
			}, react.default.createElement(Btn, {
				variant: "primary",
				onClick: install,
				disabled: busy || jobActive
			}, jobActive ? `${ENGINE_PHASE_WORD[String(job?.phase)] || "处理中"}…` : installed ? "检查更新 / 安装" : "安装客户端"), react.default.createElement(Btn, {
				onClick: start,
				disabled: busy || jobActive || !installed
			}, "启动"), react.default.createElement(Btn, {
				onClick: stop,
				disabled: busy || jobActive || !running
			}, "停止"), react.default.createElement(Btn, {
				onClick: restart,
				disabled: busy || jobActive || !installed
			}, "重启"), jobActive ? react.default.createElement(Btn, {
				variant: "ghost",
				onClick: cancelJob,
				disabled: busy
			}, "取消任务") : null, react.default.createElement(Btn, {
				variant: "ghost",
				onClick: () => {
					const next = !showLogs;
					setShowLogs(next);
					if (next) reloadLogs();
				}
			}, showLogs ? "收起日志" : "查看日志")), showLogs ? react.default.createElement("div", { style: { marginTop: 8 } }, logLines.length === 0 ? react.default.createElement("div", { className: "onm-empty" }, "暂无日志。") : react.default.createElement("div", { className: "onm-logbox" }, logLines.join("\n"))) : null, react.default.createElement("div", { className: "onm-divider" }), react.default.createElement("div", { className: "onm-grid" }, react.default.createElement(Field, {
				label: "ONENAT 服务地址",
				hint: "留空则用「ONENAT 连接与派发默认值」里的地址",
				children: react.default.createElement(TextInput, {
					value: server,
					mono: true,
					onChange: setServer,
					placeholder: "https://onenat.sooncore.com"
				})
			}), react.default.createElement(Field, {
				label: "隧道 ID",
				hint: "oneNat 后台 → 隧道详情页",
				children: react.default.createElement(TextInput, {
					value: tunnelId,
					mono: true,
					onChange: setTunnelId,
					placeholder: "Xw2dophvFo"
				})
			}), react.default.createElement(Field, {
				label: "隧道 KEY",
				hint: "只写入本机 0600 权限的客户端配置文件，不回显、不入库",
				children: react.default.createElement("div", {
					className: "onm-row",
					style: { flexWrap: "nowrap" }
				}, react.default.createElement("div", { style: {
					flex: "1 1 auto",
					minWidth: 0
				} }, react.default.createElement(TextInput, {
					value: key,
					mono: true,
					type: showKey ? "text" : "password",
					onChange: setKey,
					placeholder: "ngk-…"
				})), react.default.createElement(Btn, {
					size: "sm",
					variant: "ghost",
					onClick: () => setShowKey(!showKey),
					title: showKey ? "隐藏" : "显示"
				}, showKey ? "隐藏" : "显示"))
			})), react.default.createElement("div", {
				className: "onm-row",
				style: { marginTop: 10 }
			}, react.default.createElement(Btn, {
				onClick: applyConfig,
				disabled: busy || jobActive
			}, "拉取配置并注册")), message ? react.default.createElement(Banner, {
				kind: message.kind,
				text: message.text
			}) : null);
		}
		function ResourceCard() {
			const state = useAsync(async () => await consoleApi.resources(true) || {}, [], {});
			const all = state.value?.endpoints || [];
			const [query, setQuery] = react.default.useState("");
			const [copied, setCopied] = react.default.useState(void 0);
			const q = query.trim().toLowerCase();
			const endpoints = q ? all.filter((ep) => [
				ep.appName,
				ep.note,
				ep.mappingId,
				ep.tunnelName,
				ep.kind
			].some((s) => String(s || "").toLowerCase().includes(q))) : all;
			const copyEntry = (ep) => {
				const entry = endpointEntry(ep);
				if (!entry) return;
				const key = ep.mappingId || ep.appId;
				copyText(entry).then(() => {
					setCopied(key);
					setTimeout(() => setCopied(void 0), 1500);
				});
			};
			return react.default.createElement("div", { className: "onm-card" }, react.default.createElement("div", { className: "onm-card-head" }, react.default.createElement("h3", { className: "onm-card-title" }, "ONENAT 资源目录", react.default.createElement(Tag, { tone: "brand" }, String(all.length))), react.default.createElement("div", { className: "onm-spacer" }), all.length > 4 ? react.default.createElement("div", { className: "onm-search" }, react.default.createElement(TextInput, {
				value: query,
				onChange: setQuery,
				placeholder: "搜索资源…"
			})) : null, react.default.createElement(Btn, {
				size: "sm",
				onClick: state.reload,
				disabled: state.loading
			}, state.loading ? "刷新中…" : "↻ 刷新")), react.default.createElement("div", { className: "onm-muted" }, "在输入框用 @ 可以直接选中下列资源；条目里的公网入口是实时解析结果。"), state.error ? react.default.createElement("div", { style: { marginTop: 8 } }, react.default.createElement(Banner, {
				kind: "err",
				text: state.error
			})) : null, endpoints.length === 0 ? react.default.createElement("div", { className: "onm-empty" }, q ? "没有匹配「" + query + "」的资源" : "暂无资源（检查 ONENAT 地址与 Key，或确认 ONENAT 客户端在线）。") : react.default.createElement("div", { className: "onm-list" }, endpoints.map((ep) => react.default.createElement("div", {
				key: ep.mappingId || ep.appId,
				className: "onm-item"
			}, react.default.createElement("div", { className: "onm-item-head" }, react.default.createElement("span", { className: "onm-item-title" }, "@" + (ep.appName || ep.note || ep.mappingId)), react.default.createElement(Tag, { tone: ep.online ? "ok" : "off" }, ep.online ? "在线" : "离线"), react.default.createElement(Tag, null, String(ep.kind || "").toUpperCase()), (ep.appSkills || []).length > 0 ? react.default.createElement(Tag, null, `${ep.appSkills.length} 技能`) : null), react.default.createElement("dl", { className: "onm-meta" }, react.default.createElement(MetaRow, {
				label: "入口",
				children: react.default.createElement("span", null, react.default.createElement("span", { className: "onm-mono" }, endpointEntry(ep) || (ep.online ? "解析中…" : "离线（公网入口未分配）")), " ", react.default.createElement("button", {
					type: "button",
					className: "onm-linkbtn",
					disabled: !endpointEntry(ep),
					onClick: () => copyEntry(ep)
				}, copied === (ep.mappingId || ep.appId) ? "已复制" : "复制"))
			}), react.default.createElement(MetaRow, {
				label: "ID",
				children: react.default.createElement("span", { className: "onm-mono" }, ep.mappingId || ep.appId)
			}), react.default.createElement(MetaRow, {
				label: "隧道",
				children: ep.tunnelName || "—"
			}))))));
		}
		const BLANK_SSH = {
			id: "",
			name: "",
			host: "",
			port: "22",
			authType: "password",
			username: "root",
			password: "",
			privateKey: "",
			description: ""
		};
		/** 已有资源 → 表单初值。凭证字段一律留空：留空 = 不修改（Host 侧按 id 合并旧值）。 */
		function sshFormFrom(resource) {
			if (!resource) return { ...BLANK_SSH };
			return {
				...BLANK_SSH,
				id: resource.id || "",
				name: resource.name || "",
				host: resource.host || "",
				port: String(resource.port ?? 22),
				authType: resource.authType || "password",
				username: resource.username || "root",
				description: resource.description || ""
			};
		}
		/** SSH 资源编辑器浮层：与子智能体编辑器同一套浮层/表单语言 */
		function SshEditor(props) {
			const isEdit = Boolean(props.resource?.id);
			const [form, setForm] = react.default.useState(() => sshFormFrom(props.resource));
			const [message, setMessage] = react.default.useState(void 0);
			const [testResult, setTestResult] = react.default.useState(void 0);
			const [busy, setBusy] = react.default.useState(false);
			const [testing, setTesting] = react.default.useState(false);
			const set = (patch) => setForm((prev) => ({
				...prev,
				...patch
			}));
			const save = () => {
				if (!String(form.name || "").trim()) {
					setMessage({
						kind: "err",
						text: "请填写名称（@ 菜单里显示的名字）"
					});
					return;
				}
				if (!String(form.host || "").trim()) {
					setMessage({
						kind: "err",
						text: "请填写主机 IP / 域名"
					});
					return;
				}
				setBusy(true);
				const payload = {
					...form,
					port: Number(form.port) || 22
				};
				if (!String(payload.password || "").trim()) delete payload.password;
				if (!String(payload.privateKey || "").trim()) delete payload.privateKey;
				consoleApi.sshSave(payload).then(() => props.onSaved(isEdit ? `已更新「${form.name}」` : `已新增「${form.name}」`)).catch((err) => setMessage({
					kind: "err",
					text: String(err?.message || err)
				})).finally(() => setBusy(false));
			};
			const test = () => {
				setTesting(true);
				setTestResult("测试中…");
				consoleApi.sshTest(form.id).then((data) => {
					setTestResult(JSON.stringify(data, null, 2));
					setMessage({
						kind: data?.ok === false ? "err" : "ok",
						text: data?.ok === false ? "连通测试失败，详见下方结果。" : "连通测试通过。"
					});
				}).catch((err) => {
					setTestResult(String(err?.message || err));
					setMessage({
						kind: "err",
						text: "连通测试失败。"
					});
				}).finally(() => setTesting(false));
			};
			const hasSavedCredential = Boolean(props.resource?.hasPassword || props.resource?.hasPrivateKey);
			return react.default.createElement(Overlay, {
				title: isEdit ? `编辑 SSH 资源：${form.name || ""}` : "新增 SSH 资源",
				onClose: props.onClose,
				footer: [
					isEdit ? react.default.createElement(Btn, {
						key: "test",
						disabled: testing,
						onClick: test
					}, testing ? "测试中…" : "测试连通") : null,
					react.default.createElement("div", {
						key: "sp",
						className: "onm-spacer"
					}),
					react.default.createElement(Btn, {
						key: "cancel",
						onClick: props.onClose
					}, "取消"),
					react.default.createElement(Btn, {
						key: "save",
						variant: "primary",
						disabled: busy,
						onClick: save
					}, busy ? "保存中…" : isEdit ? "保存修改" : "新增")
				].filter(Boolean)
			}, react.default.createElement("div", { className: "onm-hint" }, "本地 SSH 资源池是 ONENAT 之外的直连补充。@ 菜单里选中后，宿主会把该资源的连接方式（与凭证策略）注入本轮上下文；凭证只在本机存储，不回传远端。"), message ? react.default.createElement(Banner, {
				kind: message.kind,
				text: message.text
			}) : null, react.default.createElement("div", { className: "onm-grid" }, react.default.createElement(Field, {
				label: "名称（@ 菜单显示）",
				children: react.default.createElement(TextInput, {
					value: form.name,
					onChange: (v) => set({ name: v }),
					placeholder: "例如 kb-136 生产机"
				})
			}), react.default.createElement(Field, {
				label: "主机 IP / 域名",
				children: react.default.createElement(TextInput, {
					value: form.host,
					mono: true,
					onChange: (v) => set({ host: v }),
					placeholder: "192.168.30.136"
				})
			}), react.default.createElement(Field, {
				label: "端口",
				children: react.default.createElement(TextInput, {
					value: form.port,
					inputMode: "numeric",
					onChange: (v) => set({ port: v }),
					placeholder: "22"
				})
			}), react.default.createElement(Field, {
				label: "登录账号",
				children: react.default.createElement(TextInput, {
					value: form.username,
					onChange: (v) => set({ username: v }),
					placeholder: "root"
				})
			}), react.default.createElement(Field, {
				label: "认证方式",
				children: react.default.createElement(Select, {
					value: form.authType,
					onChange: (v) => set({ authType: v }),
					options: [{
						value: "password",
						label: "密码"
					}, {
						value: "key",
						label: "私钥（PEM）"
					}]
				})
			}), react.default.createElement(Field, {
				label: "说明（可选）",
				children: react.default.createElement(TextInput, {
					value: form.description,
					onChange: (v) => set({ description: v }),
					placeholder: "例如 138 测试环境"
				})
			})), form.authType === "password" ? react.default.createElement(Field, {
				label: "密码",
				hint: isEdit && hasSavedCredential ? "已保存密码：留空表示不修改，填写则整体替换。只落在本机存储（~/.dsh）。" : "只落在本机存储（~/.dsh），不会回传远端。",
				children: react.default.createElement(TextInput, {
					value: form.password,
					onChange: (v) => set({ password: v }),
					placeholder: isEdit && hasSavedCredential ? "不修改请留空" : "登录密码"
				})
			}) : react.default.createElement(Field, {
				label: "私钥（PEM 全文）",
				hint: isEdit && hasSavedCredential ? "已保存私钥：留空表示不修改，粘贴新私钥则整体替换。" : "以 -----BEGIN 开头，只落在本机存储。",
				children: react.default.createElement(TextArea, {
					value: form.privateKey,
					onChange: (v) => set({ privateKey: v }),
					rows: 6,
					placeholder: "-----BEGIN OPENSSH PRIVATE KEY-----"
				})
			}), testResult ? react.default.createElement("pre", { className: "onm-pre onm-mono" }, testResult) : null);
		}
		function SshCard(props) {
			const state = useAsync(async () => await consoleApi.sshList() || [], [], []);
			const [editing, setEditing] = react.default.useState(void 0);
			const [message, setMessage] = react.default.useState(void 0);
			const [detail, setDetail] = react.default.useState(void 0);
			const resources = Array.isArray(state.value) ? state.value : [];
			return react.default.createElement("div", { className: "onm-card" }, react.default.createElement("div", { className: "onm-card-head" }, react.default.createElement("h3", { className: "onm-card-title" }, "本地 SSH 资源池", react.default.createElement(Tag, { tone: "brand" }, String(resources.length))), react.default.createElement("div", { className: "onm-spacer" }), react.default.createElement(Btn, {
				size: "sm",
				variant: "primary",
				onClick: () => setEditing(null)
			}, "＋ 新增")), react.default.createElement("div", { className: "onm-muted" }, "补充 ONENAT 之外的直连主机。@ 菜单里选中后，凭证会随资源清单一并交给执行方。"), message ? react.default.createElement("div", { style: { marginTop: 8 } }, react.default.createElement(Banner, {
				kind: message.kind,
				text: message.text
			})) : null, resources.length === 0 ? react.default.createElement("div", {
				className: "onm-muted",
				style: { marginTop: 8 }
			}, "暂无本地 SSH 资源，点右上角「新增」添加一台。") : react.default.createElement("div", { className: "onm-list" }, resources.map((r) => react.default.createElement("div", {
				key: r.id,
				className: "onm-item"
			}, react.default.createElement("div", { className: "onm-item-head" }, react.default.createElement("span", { className: "onm-item-title" }, r.name), r.lastTestOk === void 0 ? null : react.default.createElement(Tag, { tone: r.lastTestOk ? "ok" : "off" }, r.lastTestOk ? "上次连通 ✓" : "上次失败 ✗"), r.hasPassword || r.hasPrivateKey ? react.default.createElement(Tag, null, r.hasPrivateKey ? "私钥" : "密码") : react.default.createElement(Tag, { tone: "warn" }, "未设凭证")), react.default.createElement("dl", { className: "onm-meta" }, react.default.createElement(MetaRow, {
				label: "地址",
				children: react.default.createElement("span", { className: "onm-mono" }, `${r.username}@${r.host}:${r.port}`)
			}), r.description ? react.default.createElement(MetaRow, {
				label: "说明",
				children: r.description
			}) : null), react.default.createElement("div", { className: "onm-actions" }, react.default.createElement(Btn, {
				size: "sm",
				onClick: () => {
					setDetail(`[${r.name}] 测试中…`);
					consoleApi.sshTest(r.id).then((d) => setDetail(JSON.stringify(d, null, 2))).catch((e) => setDetail(String(e?.message || e)));
				}
			}, "测试"), react.default.createElement(Btn, {
				size: "sm",
				onClick: () => setEditing(r)
			}, "编辑"), react.default.createElement(Btn, {
				size: "sm",
				variant: "danger",
				onClick: () => {
					consoleApi.sshDelete(r.id).then(() => {
						state.reload();
						props.onChanged();
					});
				}
			}, "删除"))))), detail ? react.default.createElement("pre", { className: "onm-pre onm-mono" }, detail) : null, editing !== void 0 ? react.default.createElement(SshEditor, {
				resource: editing,
				onClose: () => setEditing(void 0),
				onSaved: (text) => {
					setEditing(void 0);
					setMessage({
						kind: "ok",
						text: text + "。@ 菜单会立即生效。"
					});
					state.reload();
					props.onChanged();
				}
			}) : null);
		}
		/**
		* 输入框下方的一行状态：`@` 源是否已就绪 + 当前能 @ 到多少实体。
		* 它同时是这套集成的自检入口 —— 注册失败/候选拉取失败的原因直接显示在这里。
		*/
		function MentionStatusLine() {
			const [status, setStatus] = react.default.useState(STATUS.get());
			react.default.useEffect(() => STATUS.subscribe(() => setStatus(STATUS.get())), []);
			const [busy, setBusy] = react.default.useState(false);
			const tone = status.state === "ready" ? "var(--dsw-alias-state-success-primary, #16a34a)" : status.state === "error" ? "var(--dsw-alias-state-error-primary, #dc2626)" : "var(--dsw-alias-state-warn-primary, #d97706)";
			const label = status.state === "ready" ? `oneNat@ 就绪 · ${status.agentCount} 个子智能体 / ${status.resourceCount} 个资源可 @` : `oneNat@ ${status.state === "error" ? "异常" : "等待中"}：${status.detail}`;
			const refresh = () => {
				setBusy(true);
				(async () => {
					try {
						const rows = await consoleApi.candidates("") || [];
						STATUS.set({
							state: "ready",
							sourceRegistered: STATUS.get().sourceRegistered,
							agentCount: rows.filter((r) => r.kind === "agent").length,
							resourceCount: rows.filter((r) => r.kind === "resource").length,
							detail: "已就绪"
						});
					} catch (err) {
						STATUS.set({
							state: "error",
							detail: String(err?.message || err)
						});
					} finally {
						setBusy(false);
					}
				})();
			};
			return react.default.createElement("div", { className: "onm-statusline" }, react.default.createElement("span", {
				className: "onm-statusdot",
				style: { background: tone }
			}), react.default.createElement("span", null, label), react.default.createElement(Btn, {
				size: "sm",
				variant: "ghost",
				onClick: refresh,
				disabled: busy
			}, busy ? "刷新中…" : "刷新"));
		}
		function Section(props) {
			const settings = useAsync(async () => {
				const data = await consoleApi.settingsGet() || {};
				return data.settings || data;
			}, [], {});
			const agents = useAsync(async () => await consoleApi.agentsList() || [], [], []);
			const resources = useAsync(async () => await consoleApi.resources(false) || {}, [], {});
			const refreshAll = () => {
				settings.reload();
				agents.reload();
				resources.reload();
				props.onMentionChanged?.();
			};
			const endpoints = resources.value?.endpoints || [];
			const agentList = Array.isArray(agents.value) ? agents.value : [];
			const [health, setHealth] = react.default.useState({});
			const check = react.default.useCallback((agent) => {
				setHealth((h) => ({
					...h,
					[agent.id]: { state: "checking" }
				}));
				const t0 = Date.now();
				consoleApi.agentsPing(agent.id).then((data) => {
					const ok = Boolean(data?.ping?.ok);
					setHealth((h) => ({
						...h,
						[agent.id]: ok ? {
							state: "ok",
							ms: Date.now() - t0,
							entry: data?.resolved?.baseUrl
						} : {
							state: "error",
							error: data?.ping?.error || data?.resolved?.error || "远端无响应"
						}
					}));
				}).catch((err) => setHealth((h) => ({
					...h,
					[agent.id]: {
						state: "error",
						error: String(err?.message || err)
					}
				})));
			}, []);
			const autoChecked = react.default.useRef(false);
			react.default.useEffect(() => {
				if (autoChecked.current || agentList.length === 0) return;
				autoChecked.current = true;
				agentList.filter((a) => a.enabled !== false).forEach(check);
			}, [agentList, check]);
			const enabledCount = agentList.filter((a) => a.enabled !== false).length;
			const okCount = agentList.filter((a) => health[a.id]?.state === "ok").length;
			const errCount = agentList.filter((a) => health[a.id]?.state === "error").length;
			const onlineEndpoints = endpoints.filter((e) => e.online).length;
			const configured = Boolean(settings.value?.onenat?.baseUrl && settings.value?.onenat?.apiKey);
			const stat = (k, v, sub, title) => react.default.createElement("div", {
				className: "onm-stat",
				title
			}, react.default.createElement("div", { className: "v" }, v, sub ? react.default.createElement("small", null, " " + sub) : null), react.default.createElement("div", { className: "k" }, k));
			return react.default.createElement("div", { className: "onm-root" }, react.default.createElement("div", { className: "onm-hero" }, react.default.createElement("div", { className: "onm-muted" }, "oneNat@ —— 在 DSH 输入框用 @ 指定 ONENAT 上的子智能体与资源，发送后由宿主把指认指令与资源清单注入本轮上下文。"), react.default.createElement("div", { className: "onm-stats" }, stat("子智能体", agentList.length, enabledCount === agentList.length ? "" : enabledCount + " 启用"), stat("入口在线", okCount, errCount ? errCount + " 不可达" : agentList.length ? "/ " + agentList.length : "", "打开页面时自动探测已启用的子智能体"), stat("ONENAT 资源", onlineEndpoints, "/ " + endpoints.length + " 在线"), stat("ONENAT 连接", configured ? "已配置" : "未配置", "", settings.value?.onenat?.baseUrl || "")), !configured && !settings.loading ? react.default.createElement(Banner, {
				kind: "err",
				text: "ONENAT 服务地址或 API Key 未配置：展开下方「ONENAT 连接与派发默认值」填写后，资源目录和子智能体绑定才能用。"
			}) : null, react.default.createElement("ul", { className: "onm-muted onm-tips" }, react.default.createElement("li", null, "派发：输入框打 @ 选子智能体，后面直接写任务。"), react.default.createElement("li", null, "添加：点「＋ 新增」填表，或在聊天框说「帮我添加一个绑定 KB 136 环境-DSH、角色是质检员的子智能体」。"), react.default.createElement("li", null, "资源：@ 资源后，入口与凭证策略会随本轮注入，AI 可直接使用或转交子智能体。"))), agents.error ? react.default.createElement(Banner, {
				kind: "err",
				text: agents.error
			}) : null, react.default.createElement(ConnectionCard, {
				settings: settings.value,
				onSaved: refreshAll
			}), react.default.createElement(EngineCard, {
				baseUrl: settings.value?.onenat?.baseUrl,
				onChanged: refreshAll
			}), react.default.createElement(ResourceCard, null), react.default.createElement(SshCard, { onChanged: refreshAll }), react.default.createElement(AgentCard, {
				agents: agentList,
				endpoints,
				onChanged: refreshAll,
				health,
				onCheck: check
			}));
		}
		function apply(ctx) {
			const log = (msg) => {
				console.log(`[${NS}] ${msg}`);
			};
			ctx.effect(() => insertStyles(CSS), `${NS}: styles`);
			const mention = createMentionSource(log, (counts) => {
				STATUS.set({
					state: "ready",
					sourceRegistered: true,
					...counts,
					detail: "已就绪"
				});
			});
			const ctxAny = ctx;
			if (typeof ctxAny.inject === "function") ctxAny.inject(["inputTriggers"], (scope) => {
				const triggers = scope.inputTriggers;
				if (triggers === void 0) return;
				scope.effect(() => triggers.registerSource(mention.source), `${NS}: @ source`);
				STATUS.set({
					state: "ready",
					sourceRegistered: true,
					detail: "已就绪"
				});
				log("@ 源已注册（候选：ONENAT 子智能体 / ONENAT 资源 / 本地 SSH 资源）");
				mention.refresh();
			});
			else {
				const inputTriggers = ctxAny.get?.("inputTriggers");
				if (inputTriggers !== void 0) {
					ctx.effect(() => inputTriggers.registerSource(mention.source), `${NS}: @ source`);
					STATUS.set({
						state: "ready",
						sourceRegistered: true,
						detail: "已就绪（即时读取）"
					});
				} else {
					STATUS.set({
						state: "error",
						sourceRegistered: false,
						detail: "inputTriggers 服务不可用：@ 菜单未注册（设置页仍可用）"
					});
					log("inputTriggers 服务不可用：@ 菜单未注册（管理页仍可用）");
				}
			}
			ctx.effect(() => ctx.slots.inject("settings.section", () => {
				const unregister = ctx.slots.register({
					name: "settings.section",
					id: "dsh-onenat",
					order: 42,
					label: () => "oneNat@"
				}, () => react.default.createElement(Section, { onMentionChanged: () => {
					mention.refresh();
				} }));
				return () => {
					unregister();
				};
			}), `${NS}: settings section`);
			ctx.effect(() => ctx.slots.inject("conversation.composer.dock", () => {
				const unregister = ctx.slots.register({
					name: "conversation.composer.dock",
					id: "dsh-onenat-status",
					order: 60
				}, MentionStatusLine);
				return () => {
					unregister();
				};
			}), `${NS}: composer status line`);
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map