// lib/ib-call-engine.ts
//
// IB 通话引擎（public/ib-call/ib-call-engine.js）的类型、设置存取与加载器。
//
// 引擎是从 InternalBeyond-Mobile（IB机）原样移植的脚本（源码与构建脚本在 scripts/ib-call/），
// 在浏览器里挂出 window.__ibCallApi；设置存 localStorage（引擎侧的 prelude 也读同一份 key）。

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
    return normalizeIbSttSettings(readJson(IB_STT_SETTINGS_KEY));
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
