// lib/ib-call-engine.ts
//
// IB 通话引擎（public/ib-call/ib-call-engine.js）的类型、设置存取与加载器。
//
// 引擎是从 InternalBeyond-Mobile（IB机）原样移植的脚本（源码与构建脚本在 scripts/ib-call/），
// 在浏览器里挂出 window.__ibCallApi；设置存 localStorage（引擎侧的 prelude 也读同一份 key）。

import { resolveCloudSttConfig } from "./stt-cloud";

export type IbCallTtsMode = "sys" | "cloud" | "off";
export type IbCallProvider = "oai" | "el" | "mm" | "az" | "ali" | "doubao";
export type IbCallLang = "" | "en" | "ja" | "ko";

/** 每个角色（API）单独覆盖的一套声音设置（IB 的 perApi，对应「每 API 单独配置」） */
export type IbCallPerApi = {
    use?: boolean | number;
    tts?: IbCallTtsMode;
    sysVoice?: string;
    provider?: IbCallProvider;
    ep?: string;
    key?: string;
    gid?: string;
    model?: string;
    voice?: string;
    rate?: number;
    vol?: number;
    lang?: IbCallLang;
    vbOn?: boolean;
    vbLang?: string;
    /** 语气：是否让 TA 在通话里用【语气：X】标记情绪（1/true 开，0/false 关；缺省跟随全局） */
    tone?: boolean | number;
    [key: string]: unknown;
};

/** 与引擎 prelude 的 _callDef() 对齐的通话设置（localStorage: float.ibcall.settings.v1） */
export type IbCallSettings = {
    id: "callSettings";
    on: boolean;
    tts: IbCallTtsMode;
    sysVoice: string;
    rate: number;
    vol: number;
    bargein: boolean;
    /** 声学语气：TA 说话时用【语气：X】标情绪（合成端按语气调音色） */
    tone: boolean;
    /** 云 TTS 服务商与参数（tts === "cloud" 时生效） */
    provider: IbCallProvider;
    ep: string;
    key: string;
    gid: string;
    model: string;
    voice: string;
    lang: IbCallLang;
    perApi: Record<string, IbCallPerApi>;
    readThought: boolean;
    /** 通话心跳：安静一阵后 TA 主动开口 */
    hb: boolean;
    hbSec: number;
    vision: boolean;
    [key: string]: unknown;
};

/** 语音转写设置（localStorage: float.ibcall.stt.v1；OpenAI 兼容 /audio/transcriptions，也认千问/DashScope） */
export type IbCallSttSettings = {
    endpoint: string;
    apiKey: string;
    model: string;
    /** 富转写：让模型顺带输出【声音】【情绪】一行（SenseVoice/Omni 原生标签也会解析） */
    rich: boolean;
};

export type IbCallCfg = {
    id: string;
    name: string;
    avatar: string;
    apiKey: boolean;
    vision: boolean;
    systemPrompt?: string;
    [key: string]: unknown;
};

export type IbCallEngineApi = {
    open(opts?: { video?: boolean }): Promise<void> | void;
    end(reason?: string): void;
    test(cfg?: Partial<IbCallSettings>): Promise<void> | void;
    active(): boolean;
    vid(): boolean;
    /** 引擎内部麦克风状态（麦克风打不开 / 识别接口未配 时给出可见提示用） */
    micState(): { asrOff: boolean; hasStream: boolean; sttReady: boolean; fail: string } | null;
    _onDelta(c: IbCallCfg, t: string, spk?: unknown): void;
    _onAiMsg(c: IbCallCfg, am: { id?: string; content?: string }, spk?: unknown): void;
    _onTurnEnd(c: IbCallCfg): void;
    loadCALL(force?: boolean): Promise<IbCallSettings>;
    saveCALL(): Promise<void>;
    callEffMerge(cs: IbCallSettings, fid?: string): IbCallSettings & Record<string, unknown>;
    loadVT(force?: boolean): Promise<IbCallSttSettings>;
    vtReady(): boolean;
    toneNatural(tone: string): string;
    toneAnalyze(...args: unknown[]): string;
    richParse(raw: string): { text: string; ev: string[] | null; emo: string };
    callLangClause(lang: string): string;
    callInstrBlock(): string;
    installHostStyle(): void;
    toast(msg: string, ms?: number): void;
    trackSend(key: string, ctrl: AbortController): void;
    untrackSend(key: string): void;
    isSending(key: string): boolean;
    abortSend(key: string): void;
    version: string;
};

export const IB_CALL_SETTINGS_KEY = "float.ibcall.settings.v1";
export const IB_STT_SETTINGS_KEY = "float.ibcall.stt.v1";
export const IB_CALL_SETTINGS_UPDATED_EVENT = "ib-call-settings-updated";
export const IB_CALL_OPEN_SETTINGS_EVENT = "ib-call-open-settings";
export const IB_CALL_ENGINE_SCRIPT = "/ib-call/ib-call-engine.js";

export function getIbCallApi(): IbCallEngineApi | null {
    if (typeof window === "undefined") return null;
    const api = (window as unknown as { __ibCallApi?: IbCallEngineApi }).__ibCallApi;
    return api && typeof api.open === "function" ? api : null;
}

export const DEFAULT_IB_CALL_SETTINGS: IbCallSettings = {
    id: "callSettings",
    on: true,
    tts: "sys",
    sysVoice: "",
    rate: 1,
    vol: 1,
    bargein: true,
    tone: true,
    provider: "oai",
    ep: "",
    key: "",
    gid: "",
    model: "",
    voice: "",
    lang: "",
    perApi: {},
    readThought: false,
    hb: false,
    hbSec: 45,
    vision: true,
};

export const DEFAULT_IB_STT_SETTINGS: IbCallSttSettings = {
    endpoint: "",
    apiKey: "",
    model: "whisper-1",
    rich: true,
};

const TTS_MODES: IbCallTtsMode[] = ["sys", "cloud", "off"];
const PROVIDERS: IbCallProvider[] = ["oai", "el", "mm", "az", "ali", "doubao"];
const LANGS: IbCallLang[] = ["", "en", "ja", "ko"];

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
    const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

export function normalizeIbCallSettings(raw: unknown): IbCallSettings {
    const src = (raw && typeof raw === "object" ? raw : {}) as Partial<IbCallSettings>;
    const perApi: Record<string, IbCallPerApi> = {};
    if (src.perApi && typeof src.perApi === "object") {
        for (const [k, v] of Object.entries(src.perApi)) {
            if (v && typeof v === "object") perApi[k] = { ...(v as IbCallPerApi) };
        }
    }
    return {
        ...DEFAULT_IB_CALL_SETTINGS,
        ...src,
        id: "callSettings",
        on: src.on !== false,
        tts: TTS_MODES.includes(src.tts as IbCallTtsMode) ? (src.tts as IbCallTtsMode) : "sys",
        sysVoice: String(src.sysVoice || ""),
        rate: clampNum(src.rate, 0.5, 2, 1),
        vol: clampNum(src.vol, 0.1, 1, 1),
        bargein: src.bargein !== false,
        tone: src.tone !== false,
        provider: PROVIDERS.includes(src.provider as IbCallProvider) ? (src.provider as IbCallProvider) : "oai",
        ep: String(src.ep || ""),
        key: String(src.key || ""),
        gid: String(src.gid || ""),
        model: String(src.model || ""),
        voice: String(src.voice || ""),
        lang: LANGS.includes(src.lang as IbCallLang) ? (src.lang as IbCallLang) : "",
        perApi,
        readThought: src.readThought === true,
        hb: src.hb === true,
        hbSec: Math.round(clampNum(src.hbSec, 20, 600, 45)),
        vision: src.vision !== false,
    };
}

export function normalizeIbSttSettings(raw: unknown): IbCallSttSettings {
    const src = (raw && typeof raw === "object" ? raw : {}) as Partial<IbCallSttSettings>;
    return {
        endpoint: String(src.endpoint || ""),
        apiKey: String(src.apiKey || ""),
        model: String(src.model || "").trim() || "whisper-1",
        rich: src.rich !== false,
    };
}

function readJson(key: string): unknown {
    if (typeof window === "undefined") return null;
    try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

export function loadIbCallSettings(): IbCallSettings {
    return normalizeIbCallSettings(readJson(IB_CALL_SETTINGS_KEY));
}

export function loadIbSttSettings(): IbCallSttSettings {
    const raw = readJson(IB_STT_SETTINGS_KEY);
    // 2026-12-17：只要这个 key 已经存在（哪怕 apiKey 暂时为空——用户正在清空重填），就原样尊重，
    // 不能再用旧配置回填；否则用户每改一个字/清一次密钥就被旧值覆盖，怎么改都还是 404。
    if (raw && typeof raw === "object") return normalizeIbSttSettings(raw);
    // 一次性迁移：旧版 float 通话的语音识别配置（通话面板覆盖项 call-stt-override-v1，
    // 或设置里的全局语音配置）是另一份存储；IB 通话引擎只认 float.ibcall.stt.v1。
    // 首次升级到 IB 通话时沿用过来，之后不再回填。
    try {
        const legacy = resolveCloudSttConfig();
        if (legacy && legacy.apiKey.trim()) {
            const seeded: IbCallSttSettings = {
                endpoint: String(legacy.baseUrl || "").trim(),
                apiKey: String(legacy.apiKey || "").trim(),
                model: String(legacy.model || "").trim() || "whisper-1",
                rich: true,
            };
            try { window.localStorage.setItem(IB_STT_SETTINGS_KEY, JSON.stringify(seeded)); } catch { /* ignore */ }
            return seeded;
        }
    } catch { /* ignore */ }
    return normalizeIbSttSettings(null);
}

/** 保存通话设置：写 localStorage，刷新引擎缓存（loadCALL(true)），并广播给界面 */
export function saveIbCallSettings(next: IbCallSettings): IbCallSettings {
    const normalized = normalizeIbCallSettings(next);
    try {
        window.localStorage.setItem(IB_CALL_SETTINGS_KEY, JSON.stringify(normalized));
    } catch {
        /* 存储写满等极端情况：仍把新值推给引擎内存 */
    }
    const api = getIbCallApi();
    if (api) {
        try {
            void Promise.resolve(api.loadCALL(true)).catch(() => undefined);
        } catch {
            /* ignore */
        }
    }
    try {
        window.dispatchEvent(new CustomEvent(IB_CALL_SETTINGS_UPDATED_EVENT, { detail: { settings: normalized } }));
    } catch {
        /* ignore */
    }
    return normalized;
}

export function saveIbSttSettings(next: IbCallSttSettings): IbCallSttSettings {
    const normalized = normalizeIbSttSettings(next);
    try {
        window.localStorage.setItem(IB_STT_SETTINGS_KEY, JSON.stringify(normalized));
    } catch {
        /* ignore */
    }
    const api = getIbCallApi();
    if (api) {
        try {
            void Promise.resolve(api.loadVT(true)).catch(() => undefined);
        } catch {
            /* ignore */
        }
    }
    try {
        window.dispatchEvent(new CustomEvent(IB_CALL_SETTINGS_UPDATED_EVENT, { detail: { stt: normalized } }));
    } catch {
        /* ignore */
    }
    return normalized;
}

/** 某个角色在当前设置下实际生效的语气开关（perApi[fid].tone 缺省跟随全局 tone） */
export function isIbCallToneOn(settings: IbCallSettings, fid?: string): boolean {
    const p = fid ? settings.perApi?.[fid] : undefined;
    if (p && p.tone !== undefined && p.tone !== null) return !!p.tone;
    return settings.tone !== false;
}

/** 某角色是否单独启用了一套 perApi 覆盖（设置面板里「为 TA 单独配置声音」） */
export function isIbCallPerApiEnabled(settings: IbCallSettings, fid?: string): boolean {
    const p = fid ? settings.perApi?.[fid] : undefined;
    return !!(p && p.use);
}

let engineLoading: Promise<IbCallEngineApi | null> | null = null;

/** 按需加载引擎脚本（单例）；加载失败返回 null 且允许下次重试 */
export function loadIbCallEngine(): Promise<IbCallEngineApi | null> {
    if (typeof window === "undefined") return Promise.resolve(null);
    const existing = getIbCallApi();
    if (existing) return Promise.resolve(existing);
    if (engineLoading) return engineLoading;
    engineLoading = new Promise<IbCallEngineApi | null>((resolve) => {
        try {
            const s = document.createElement("script");
            s.src = IB_CALL_ENGINE_SCRIPT;
            s.async = true;
            s.dataset.ibCallEngine = "1";
            s.onload = () => {
                const api = getIbCallApi();
                if (!api) engineLoading = null;
                resolve(api);
            };
            s.onerror = () => {
                engineLoading = null;
                try {
                    s.remove();
                } catch {
                    /* ignore */
                }
                resolve(null);
            };
            document.head.appendChild(s);
        } catch {
            engineLoading = null;
            resolve(null);
        }
    });
    return engineLoading;
}

/* ── 麦克风自检 ───────────────────────────────────────────────────────────────
 * 手机端（尤其 Android WebView 壳）里 getUserMedia 可能被三层东西挡住：
 *   ① 非安全上下文（http 明文站点）→ navigator.mediaDevices 直接不存在；
 *   ② App 的 RECORD_AUDIO 系统权限 → onPermissionRequest 里转授给网页；
 *   ③ WebView 记住了本站点「拒绝」→ 之后连弹窗都不再弹，只能清 App 数据/重装。
 * 这里把三层分开探测，失败时给出能直接照做的中文指引。探测拿到的轨道会立刻停掉，
 * 不会抢占通话引擎的麦克风。
 * ───────────────────────────────────────────────────────────────────────── */
export type IbMicProbe = {
    secure: boolean;
    hasMediaDevices: boolean;
    permission: "granted" | "denied" | "prompt" | "unknown";
    ok: boolean;
    error: string;
    hint: string;
};

/** 只查权限状态，不占用麦克风（通话屏打开前用） */
export async function queryIbMicPermission(): Promise<IbMicProbe["permission"]> {
    if (typeof navigator === "undefined") return "unknown";
    try {
        const perms = (navigator as Navigator & { permissions?: Permissions }).permissions;
        if (!perms?.query) return "unknown";
        const status = await perms.query({ name: "microphone" } as unknown as PermissionDescriptor);
        return status.state === "granted" || status.state === "denied" || status.state === "prompt" ? status.state : "unknown";
    } catch {
        return "unknown";
    }
}

export async function probeIbCallMicrophone(): Promise<IbMicProbe> {
    const secure = typeof window !== "undefined" && window.isSecureContext === true;
    const hasMediaDevices = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
    const permission = await queryIbMicPermission();
    // 通话进行中：麦克风已被 IB 引擎的采集流占着，这时再 getUserMedia 第二路必然
    // NotReadableError（同一进程/同一设备不能开两路采集），不能据此判定“麦克风坏了”。
    try {
        const api = getIbCallApi();
        const st = api && api.active() ? api.micState?.() : null;
        if (st && st.hasStream) {
            return {
                secure, hasMediaDevices,
                permission: permission === "prompt" ? "granted" : permission,
                ok: true, error: "",
                hint: "通话正在进行，麦克风正被通话引擎正常占用；要单独检测请先挂断再点。",
            };
        }
    } catch { /* ignore */ }
    let ok = false;
    let error = "";
    if (!hasMediaDevices) {
        error = secure ? "此环境不提供 navigator.mediaDevices.getUserMedia" : "非 HTTPS 环境浏览器禁用麦克风";
    } else {
        let stream: MediaStream | null = null;
        // 依次尝试：带降噪回声消除 → 关掉全部处理 → 最简约束。部分机型/ROM 对
        // echoCancellation 等约束组合支持不好，只会在带约束时启动失败。
        const tries: MediaStreamConstraints[] = [
            { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } },
            { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } },
            { audio: true },
        ];
        for (const constraints of tries) {
            try {
                stream = await navigator.mediaDevices.getUserMedia(constraints);
                ok = true;
                break;
            } catch (err) {
                const name = err instanceof DOMException ? err.name : "";
                const msg = err instanceof Error ? err.message : String(err);
                error = name ? `${name}：${msg}` : msg;
                // 权限被拒/没有设备，换约束没有意义，直接停
                if (/NotAllowedError|PermissionDeniedError|SecurityError|NotFoundError|DevicesNotFoundError/i.test(error)) break;
            }
        }
        try { stream?.getTracks().forEach(t => t.stop()); } catch { /* ignore */ }
    }

    let hint: string;
    if (ok) {
        hint = "麦克风可用。若通话里仍没有反应，去「听写」页确认识别接口的 Endpoint / Key / 模型已填好。";
    } else if (!secure) {
        hint = "当前页面不是 HTTPS 安全上下文，浏览器/WebView 会直接禁用麦克风。把站点换成 https（或只在 localhost / 127.0.0.1 调试），再重新打开。";
    } else if (!hasMediaDevices) {
        hint = "WebView 不提供 getUserMedia。请在应用商店把「Android System WebView」和 Chrome 更到新版后重启手机；确认站点是 https。";
    } else if (/NotAllowedError|PermissionDeniedError|SecurityError/i.test(error)) {
        hint = "麦克风权限被拒绝。①系统设置 → 应用 → 本 App → 权限 → 麦克风 → 允许；②若已经是允许但仍失败，说明 WebView 把本站点记成了「拒绝」，需在系统设置里清除本 App 的「存储/数据」（或卸载重装 APK），之后重新授权。清除数据会带走本地聊天记录，请先在小手机里导出备份。";
    } else if (/NotFoundError|DevicesNotFoundError|OverconstrainedError/i.test(error)) {
        hint = "没有检测到可用的麦克风设备：检查是否被耳机/蓝牙占用，或系统录音权限是否正常。";
    } else if (/NotReadableError|TrackStartError|AbortError/i.test(error)) {
        hint = "麦克风启动失败（典型原因：①APK 还是旧壳——需安装 1.0.30 及以后重新构建的 APK，旧壳缺少 MODIFY_AUDIO_SETTINGS，Android 15+/17 上授权后仍会报这个错；②麦克风正被别的 App 占用；③系统隐私里关了本 App 的麦克风）。装好新 APK 仍失败时：关掉录音机/语音助手/其他通话或直播 App，检查系统设置 → 应用 → 本 App → 权限 → 麦克风为「允许」，再重启手机试。";
    } else {
        hint = "打开麦克风失败。可尝试重启 App、更新 Android System WebView，或清除本 App 数据后重新授权（记得先导出备份）。";
    }
    return { secure, hasMediaDevices, permission, ok, error, hint };
}

/* ── IB 语气标记（【语气：X】/【笑】/【声：…】）清洗：只给合成端，气泡与历史里不显示 ── */
const RE_IB_SOUND_MARK = /【(?:笑|轻笑|偷笑|憋笑|叹气|呼气|吸气|倒吸气|清嗓子|打哈欠|吸鼻子|哽咽|停顿|亲一下|哼|唱)】/g;
const RE_IB_SOUND_FREE = /【声[:：]\s*[^】\n]{1,80}】/g;
const RE_IB_TONE_MARK = /【语气[:：][^】]{1,6}】\s*/g;

export function stripIbSpeechMarks(text: string): string {
    const s = String(text || "");
    if (s.indexOf("【") === -1) return s;
    return s.replace(RE_IB_TONE_MARK, "").replace(RE_IB_SOUND_MARK, "").replace(RE_IB_SOUND_FREE, "");
}

/** IB 通话系统提示里的「语气」段（原文来自 IB 的 _ibToneCallClause，按 float 的说明微调） */
export const IB_TONE_CALL_CLAUSE =
    "\n\n【语气·通话】通话里你说的每一句开头标一个【语气：X】，X 从这十八个里选一个：平静、温柔、开心、撒娇、难过、生气、惊讶、耳语、困倦、心疼、逗你、得意、吃醋、闹别扭、慌乱、感动、犹豫、认真。标记只给合成端，不会显示、不会念出来；X 只写在标记里，不要再写进原文。开口先短短接住对方，再往下说；夜里轻一些。";

export const IB_TONE_CALL_EL_CLAUSE =
    "\n句中声音同语音条（中文名如【笑】【叹气】，或【声：英文描述】），一句最多一个。";

/* ══════════════════════════════════════════════════════════════════════════
 * 听写（语音识别）接口的自检工具
 *
 * 2026-12-17：手机上出现过「识别失败：HTTP 404：Server action not found.」——
 * 填的接口地址不是 http(s):// 开头时，fetch 会把它当成相对路径拼到网页站点自己身上，
 * 打到 Next.js 页面路由返回这句 404。这里按引擎 vtUrl 的同一套规则把「实际会请求的地址」
 * 算出来给设置页显示，并提供一段真实录音去测通不通。
 * ══════════════════════════════════════════════════════════════════════════ */

const RE_DS_NATIVE_STT = /^(qwen-audio-[\d.]+-asr-flash|fun-asr-flash)(?!.*(filetrans|streaming|realtime))/i;
const RE_CHAT_AUDIO_STT = /^qwen[\w.-]*(asr|omni)/i;

/** 与引擎 ib_stt.js 的 vtUrl / _vtViaChatM / _vtViaDsM 同规则，算出真正 POST 的地址 */
export function resolveIbSttPostUrl(endpoint: string, model: string): { url: string; ok: boolean; error?: string } {
    const m = String(model || "").trim();
    const norm = (ep: string, def: string): string => {
        let raw = String(ep == null ? "" : ep).trim().replace(/／/g, "/");
        if (!raw) return def;
        if (!/^https?:\/\//i.test(raw)) {
            if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(?::\d+)?(\/|$)/i.test(raw)) raw = "https://" + raw;
            else throw new Error("接口地址要填完整网址，例如 https://api.siliconflow.cn/v1");
        }
        return raw.replace(/\/+$/, "");
    };
    const finalize = (url: string): { url: string; ok: boolean; error?: string } => {
        let u: URL;
        try { u = new URL(url); } catch { return { url, ok: false, error: "接口地址格式不对" }; }
        if (u.protocol !== "https:" && u.protocol !== "http:") return { url, ok: false, error: "接口地址要以 https:// 开头" };
        if (typeof window !== "undefined" && u.origin === window.location.origin) {
            return {
                url, ok: false,
                error: "这是本应用自己的站点地址，请求会打到网页上（就是那个 404 Server action not found）。请填服务商 API 地址，例如 https://api.siliconflow.cn/v1",
            };
        }
        return { url, ok: true };
    };
    try {
        const dsNative = RE_DS_NATIVE_STT.test(m);
        const chatAudio = RE_CHAT_AUDIO_STT.test(m) && !dsNative;
        if (dsNative) {
            let org = "https://dashscope.aliyuncs.com";
            try {
                const raw = norm(endpoint, "");
                if (raw) { const u0 = new URL(raw); if (u0.origin && u0.origin !== "null") org = u0.origin; }
            } catch { /* ignore */ }
            return finalize(org + "/api/v1/services/aigc/multimodal-generation/generation");
        }
        if (chatAudio) {
            let base = norm(endpoint, "https://dashscope.aliyuncs.com/compatible-mode/v1")
                .replace(/\/audio\/transcriptions$/i, "").replace(/\/chat\/completions$/i, "");
            if (!/\/v\d+$/i.test(base)) base += "/v1";
            return finalize(base + "/chat/completions");
        }
        let u = norm(endpoint, "https://api.openai.com/v1");
        if (!/\/audio\/transcriptions$/i.test(u)) {
            if (!/\/v\d+$/i.test(u)) u += "/v1";
            u += "/audio/transcriptions";
        }
        return finalize(u);
    } catch (err) {
        return { url: "", ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}

export type IbSttTestResult = { ok: boolean; url: string; detail: string };

/** 录一小段音（默认 4 秒）真的打一次识别接口，把 HTTP 状态和返回内容带回来 */
export async function testIbSttConnection(stt: IbCallSttSettings, ms = 4000): Promise<IbSttTestResult> {
    const model = String(stt.model || "").trim() || "whisper-1";
    const key = String(stt.apiKey || "").trim();
    const resolved = resolveIbSttPostUrl(stt.endpoint, model);
    if (!resolved.ok) return { ok: false, url: resolved.url, detail: resolved.error || "接口地址无效" };
    if (!key) return { ok: false, url: resolved.url, detail: "还没填 API Key" };
    if (RE_DS_NATIVE_STT.test(model) || RE_CHAT_AUDIO_STT.test(model)) {
        return { ok: false, url: resolved.url, detail: "该模型（千问/百炼原生）不在这里自动测，地址规则已按它算好；请直接在通话里试说一句。" };
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        return { ok: false, url: resolved.url, detail: "此环境不能录音（需要 HTTPS + MediaRecorder），请直接在通话里试。" };
    }
    let stream: MediaStream | null = null;
    try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t)) || "";
        const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        const chunks: Blob[] = [];
        rec.ondataavailable = ev => { if (ev.data && ev.data.size) chunks.push(ev.data); };
        const stopped = new Promise<void>(resolve => { rec.onstop = () => resolve(); });
        rec.start();
        await new Promise(r => setTimeout(r, ms));
        rec.stop();
        await stopped;
        stream.getTracks().forEach(t => t.stop());
        stream = null;
        const type = rec.mimeType || mime || "audio/webm";
        const blob = new Blob(chunks, { type });
        const ext = /mp4/.test(type) ? "mp4" : /ogg/.test(type) ? "ogg" : "webm";
        const fd = new FormData();
        fd.append("file", blob, "test." + ext);
        fd.append("model", model);
        if (/^glm-asr/i.test(model)) fd.append("stream", "false");
        const ac = new AbortController();
        const tmr = setTimeout(() => ac.abort(), 30000);
        let res: Response;
        try {
            res = await fetch(resolved.url, { method: "POST", headers: { Authorization: "Bearer " + key }, body: fd, signal: ac.signal });
        } finally {
            clearTimeout(tmr);
        }
        const text = await res.text();
        const shown = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
        if (!res.ok) return { ok: false, url: resolved.url, detail: `HTTP ${res.status}：${shown || "(空响应)"}` };
        let parsedText = "";
        try {
            const j = JSON.parse(text) as { text?: string; data?: { text?: string } };
            parsedText = String(j.text || (j.data && j.data.text) || "");
        } catch {
            parsedText = text.trim();
        }
        return {
            ok: true, url: resolved.url,
            detail: parsedText ? `识别成功：${parsedText.slice(0, 80)}` : `HTTP ${res.status} 通了，但没识别出文字（确认对着麦克风说话）`,
        };
    } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, url: resolved.url, detail: "测试失败：" + (name ? `${name}：` : "") + msg.slice(0, 120) };
    } finally {
        try { stream?.getTracks().forEach(t => t.stop()); } catch { /* ignore */ }
    }
}
