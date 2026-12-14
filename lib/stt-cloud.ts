// lib/stt-cloud.ts — 云端语音识别（按住说话）
//
// 非 iOS 设备的通话不再依赖浏览器 Web Speech API（国内安卓基本不可用，且持续
// 开麦会把整页音频会话钉在通话模式）。改为微信式按住说话：按住用 MediaRecorder
// 录一段音，松手后发给 OpenAI 兼容的 /audio/transcriptions 转文字。麦克风只在
// 按住的几秒内打开，松手立刻释放，不再有音频会话残留问题。
// iOS 保持原有 Web Speech 免提方案（见 tts-service.ts 的会话说明）。

import { loadBindingConfig, loadVoiceConfigs, resolveBinding } from "./settings-storage";
import type { VoiceApiConfig } from "./settings-types";

export type CloudSttConfig = {
    baseUrl: string;
    apiKey: string;
    model: string;
    /** 识别语言（ISO 639-1，如 zh），默认 zh */
    language?: string;
    /** 上下文提示词，帮助模型理解专有名词 */
    prompt?: string;
};

const DEFAULT_STT_MODEL = "FunAudioLLM/SenseVoiceSmall";
const TRANSCRIBE_TIMEOUT_MS = 60_000;
// 录音兜底上限：忘记松手/指针事件丢失时自动停，避免无限占用麦克风
const MAX_RECORDING_MS = 60_000;

/**
 * 默认识别模型按接口地址选择：硅基流动（SiliconFlow）必须用 SenseVoiceSmall，
 * 写死 whisper-1 会被服务端直接拒绝；官方 OpenAI 才用 whisper-1。
 */
export function defaultSttModel(baseUrl?: string): string {
    const url = (baseUrl || "").toLowerCase();
    if (url.includes("openai.com")) return "whisper-1";
    return DEFAULT_STT_MODEL;
}

/** 只有 whisper 系模型接受 language / prompt 参数，SenseVoice 等传了会报错。 */
function supportsLanguageHints(model: string): boolean {
    return /whisper/i.test(model);
}

function toCloudSttConfig(config: VoiceApiConfig | undefined | null): CloudSttConfig | null {
    if (!config || config.provider !== "OpenAI") return null;
    if (!config.apiKey?.trim()) return null;
    if (config.enableSTT === false) return null;
    const baseUrl = (config.baseUrl || "https://api.siliconflow.cn/v1").trim().replace(/\/+$/, "");
    return {
        baseUrl,
        apiKey: config.apiKey.trim(),
        model: config.sttModel?.trim() || defaultSttModel(baseUrl),
    };
}

/**
 * 通话页设置面板的独立 STT 覆盖配置（localStorage）。
 * 有这个时优先级最高，不再回落全局语音配置。
 */
const CALL_STT_OVERRIDE_KEY = "call-stt-override-v1";

function loadCallSttOverride(): CloudSttConfig | null {
    try {
        const raw = typeof window !== "undefined" ? window.localStorage.getItem(CALL_STT_OVERRIDE_KEY) : null;
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<CloudSttConfig>;
        if (!parsed.apiKey?.trim() || !parsed.baseUrl?.trim()) return null;
        const baseUrl = parsed.baseUrl.trim().replace(/\/+$/, "");
        const stored = parsed.model?.trim();
        // 旧版本默认写死 whisper-1，硅基流动会直接报错：按地址自动校正
        const model = !stored || (stored === "whisper-1" && !baseUrl.includes("openai.com"))
            ? defaultSttModel(baseUrl)
            : stored;
        return {
            baseUrl,
            apiKey: parsed.apiKey.trim(),
            model,
            language: parsed.language?.trim() || "zh",
            prompt: parsed.prompt?.trim() || undefined,
        };
    } catch { return null; }
}

/**
 * 解析可用的云端识别配置：优先通话页面板的覆盖配置，其次角色绑定的语音配置
 * （须为 OpenAI 兼容且启用 STT），否则取第一个满足条件的语音配置。
 * 没有则返回 null（通话回落到旧输入方式）。
 */
export function resolveCloudSttConfig(characterId?: string): CloudSttConfig | null {
    const override = loadCallSttOverride();
    if (override) return override;
    const configs = loadVoiceConfigs();
    if (characterId) {
        const bindings = loadBindingConfig();
        const slot = resolveBinding(bindings, characterId, "chat");
        const bound = configs.find(c => c.id === slot.voiceConfigId);
        const fromBound = toCloudSttConfig(bound);
        if (fromBound) return fromBound;
    }
    for (const config of configs) {
        const cloud = toCloudSttConfig(config);
        if (cloud) return cloud;
    }
    return null;
}

export function isCallRecordingSupported(): boolean {
    return typeof navigator !== "undefined"
        && !!navigator.mediaDevices?.getUserMedia
        && typeof MediaRecorder !== "undefined";
}

export type ActiveCallRecording = {
    /** 松手：停止录音并返回音频（没录到内容返回 null）。 */
    stop: () => Promise<Blob | null>;
    /** 取消：丢弃已录内容，立即释放麦克风。 */
    cancel: () => void;
};

/** 按下开始录音。resolve 时麦克风已经在录；权限被拒等失败会 reject。 */
export async function startCallRecording(): Promise<ActiveCallRecording> {
    if (!isCallRecordingSupported()) throw new Error("当前环境不支持录音");

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => {
        throw new Error("麦克风权限被拒绝或不可用");
    });

    // 优先 opus：体积小、转写接口普遍支持
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]
        .find(m => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } });
    const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32_000 })
        : new MediaRecorder(stream);

    const chunks: Blob[] = [];
    let finished = false;
    let cancelled = false;
    let resolveStop: ((blob: Blob | null) => void) | null = null;

    const releaseMic = () => {
        try { stream.getTracks().forEach(track => track.stop()); } catch { /* ignore */ }
    };

    recorder.ondataavailable = event => {
        if (event.data && event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(maxTimer);
        releaseMic();
        if (cancelled) { resolveStop?.(null); return; }
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        resolveStop?.(blob.size > 0 ? blob : null);
    };
    recorder.onerror = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(maxTimer);
        releaseMic();
        resolveStop?.(null);
    };

    const maxTimer = window.setTimeout(() => {
        try { recorder.stop(); } catch { /* ignore */ }
    }, MAX_RECORDING_MS);

    recorder.start();

    return {
        stop: () => new Promise<Blob | null>(resolve => {
            resolveStop = resolve;
            if (finished) { resolve(null); return; }
            try { recorder.stop(); } catch { recorder.onstop?.(new Event("stop") as never); }
        }),
        cancel: () => {
            cancelled = true;
            if (finished) return;
            try { recorder.stop(); } catch {
                finished = true;
                window.clearTimeout(maxTimer);
                releaseMic();
            }
        },
    };
}

/** Float32 PCM → 16bit 单声道 WAV */
function encodeWav(samples: Float32Array, sampleRate: number): Blob {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeStr = (offset: number, text: string) => {
        for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, samples.length * 2, true);
    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([buffer], { type: "audio/wav" });
}

/**
 * 把任意录音 Blob 转成 WAV。硅基流动的 SenseVoice 只吃 wav/mp3 等固定格式，
 * MediaRecorder 录出的 webm 会被拒；转到 wav 后两条录音链路格式统一。
 * 解码失败（浏览器不支持该编码）时返回 null，调用方改用原始 Blob。
 */
async function convertToWav(blob: Blob): Promise<Blob | null> {
    if (typeof window === "undefined") return null;
    const AudioCtxCtor = window.AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return null;
    const ctx = new AudioCtxCtor();
    try {
        const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
        const channels = decoded.numberOfChannels;
        const length = decoded.length;
        const mono = new Float32Array(length);
        for (let c = 0; c < channels; c++) {
            const data = decoded.getChannelData(c);
            for (let i = 0; i < length; i++) mono[i] += data[i] / channels;
        }
        return encodeWav(mono, decoded.sampleRate);
    } catch {
        return null;
    } finally {
        try { void ctx.close(); } catch { /* ignore */ }
    }
}

/** 调 OpenAI 兼容 /audio/transcriptions 把录音转文字（硅基流动 SenseVoice 优先）。 */
export async function transcribeAudioBlob(blob: Blob, config: CloudSttConfig): Promise<string> {
    // 统一成 WAV 再上传：SenseVoice 不接受 webm。
    const originalType = (blob.type || "").toLowerCase();
    const wav = originalType.includes("wav") ? blob : (await convertToWav(blob)) || blob;
    const type = (wav.type || "").toLowerCase();
    const ext = type.includes("wav") ? "wav"
        : type.includes("mp4") ? "mp4"
        : type.includes("ogg") ? "ogg"
        : "webm";

    const model = config.model?.trim() || defaultSttModel(config.baseUrl);
    const form = new FormData();
    form.set("model", model);
    form.set("file", wav, `audio.${ext}`);
    // SenseVoice 自带语气/声音标签，传 language / prompt 会被服务端拒绝，只给 whisper 系
    if (supportsLanguageHints(model)) {
        form.set("language", config.language || "zh");
        if (config.prompt?.trim()) form.set("prompt", config.prompt.trim());
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TRANSCRIBE_TIMEOUT_MS);
    try {
        const res = await fetch(`${config.baseUrl}/audio/transcriptions`, {
            method: "POST",
            headers: { Authorization: `Bearer ${config.apiKey}` },
            body: form,
            signal: controller.signal,
        });
        if (!res.ok) {
            const text = await res.text().catch(() => "");
            let hint = "";
            if (res.status === 400) hint = `（请求被拒绝，请确认模型名是否为 ${model} 对应的服务商模型）`;
            else if (res.status === 401) hint = "（API Key 无效或未授权，请检查语音设置里的 Key）";
            else if (res.status === 403) hint = "（无权访问该接口/模型，请确认 Key 权限与模型名）";
            else if (res.status === 404) hint = "（接口地址不存在，请确认 Base URL 是否以 /v1 结尾）";
            else if (res.status === 429) hint = "（请求频率或额度超限）";
            else if (res.status >= 500) hint = "（服务端错误，稍后重试）";
            throw new Error(`语音识别失败 ${res.status}: ${text.slice(0, 200)} ${hint}`);
        }
        const contentType = (res.headers.get("content-type") || "").toLowerCase();
        if (contentType.includes("json")) {
            const data = await res.json() as { text?: unknown };
            // SenseVoice 会带 <|zh|><|HAPPY|> 之类标签，原样保留给大模型感知语气
            return typeof data.text === "string" ? data.text.trim() : "";
        }
        // response_format=text 风格的中转直接回纯文本
        return (await res.text()).trim();
    } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
            throw new Error(`语音识别超时（超过 ${Math.round(TRANSCRIBE_TIMEOUT_MS / 1000)} 秒无响应）`);
        }
        if (e instanceof TypeError) {
            // fetch 网络层失败：断网、DNS、或浏览器跨域（CORS）被拒都走这里
            throw new Error("无法连接语音识别服务：请检查网络、接口地址是否正确，以及该域名是否允许浏览器跨域访问（CORS）");
        }
        throw e;
    } finally {
        clearTimeout(timer);
    }
}
