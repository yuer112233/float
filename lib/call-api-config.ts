// lib/call-api-config.ts — 通话内独立 API 配置（localStorage 持久化）
//
// 通话页设置面板允许用户在不进入全局「设置 → 语音」的情况下，直接为通话链路
// 配置 OpenAI 兼容的 STT / TTS 接口（支持第三方反代）。配置存本机 localStorage，
// 优先级高于角色绑定；留空即清除、回落到角色绑定的语音配置。

import type { VoiceApiConfig } from "./settings-types";
import { loadBindingConfig, loadVoiceConfigs, resolveBinding } from "./settings-storage";

export type CallTtsOverride = {
    baseUrl: string;
    apiKey: string;
    model: string;
    voice: string;
};

const CALL_TTS_OVERRIDE_KEY = "call-tts-override-v1";

export function loadCallTtsOverride(): CallTtsOverride | null {
    try {
        const raw = typeof window !== "undefined" ? window.localStorage.getItem(CALL_TTS_OVERRIDE_KEY) : null;
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<CallTtsOverride>;
        if (!parsed.baseUrl?.trim() || !parsed.apiKey?.trim()) return null;
        return {
            baseUrl: parsed.baseUrl.trim().replace(/\/+$/, ""),
            apiKey: parsed.apiKey.trim(),
            model: parsed.model?.trim() || "tts-1",
            voice: parsed.voice?.trim() || "alloy",
        };
    } catch { return null; }
}

export function saveCallTtsOverride(cfg: CallTtsOverride | null): void {
    if (typeof window === "undefined") return;
    if (!cfg || !cfg.baseUrl.trim() || !cfg.apiKey.trim()) {
        window.localStorage.removeItem(CALL_TTS_OVERRIDE_KEY);
        return;
    }
    window.localStorage.setItem(CALL_TTS_OVERRIDE_KEY, JSON.stringify(cfg));
}

function fromVoiceApiConfig(config: VoiceApiConfig | null | undefined): CallTtsOverride | null {
    if (!config || config.provider !== "OpenAI") return null;
    if (!config.apiKey?.trim()) return null;
    if (config.enableTTS === false) return null;
    return {
        baseUrl: (config.baseUrl || "https://api.openai.com/v1").trim().replace(/\/+$/, ""),
        apiKey: config.apiKey.trim(),
        model: config.model?.trim() || "tts-1",
        voice: config.defaultVoice?.trim() || "alloy",
    };
}

/** 通话 TTS 生效配置：面板覆盖优先，其次角色绑定，再退第一个 OpenAI 兼容语音配置。 */
export function resolveCallTtsConfig(characterId: string, appId?: "chat" | "video"): CallTtsOverride | null {
    const override = loadCallTtsOverride();
    if (override) return override;
    const configs = loadVoiceConfigs();
    if (characterId) {
        const bindings = loadBindingConfig();
        const slot = resolveBinding(bindings, characterId, appId ?? "chat");
        const bound = configs.find(c => c.id === slot.voiceConfigId);
        const fromBound = fromVoiceApiConfig(bound);
        if (fromBound) return fromBound;
    }
    for (const config of configs) {
        const cloud = fromVoiceApiConfig(config);
        if (cloud) return cloud;
    }
    return null;
}

/** 把通话覆盖配置转成 synthesizeSpeech 可用的 VoiceApiConfig（不改角色绑定）。 */
export function callTtsAsVoiceConfig(cfg: CallTtsOverride): VoiceApiConfig {
    return {
        id: "call-tts-override",
        name: "通话 TTS 覆盖",
        provider: "OpenAI",
        baseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey,
        model: cfg.model,
        defaultVoice: cfg.voice,
    } as VoiceApiConfig;
}
