"use client";

// IB 语音通话设置面板（浮层，铺在手机壳内的通话层/设置页上）。
//
// 设置项全部落 localStorage（float.ibcall.settings.v1 / float.ibcall.stt.v1），
// 引擎的 prelude 读同一份 key；每次修改即保存并刷新引擎缓存（saveIbCallSettings）。

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Mic, Play, X } from "lucide-react";

import { Input, Toggle } from "@/components/ui/form";
import { getIbCallApi, isIbCallPerApiEnabled, loadIbCallSettings, loadIbSttSettings, probeIbCallMicrophone, resolveIbSttPostUrl, saveIbCallSettings, saveIbSttSettings, testIbSttConnection, type IbCallLang, type IbCallPerApi, type IbCallProvider, type IbCallSettings, type IbCallSttSettings, type IbCallTtsMode, type IbMicProbe, type IbSttTestResult } from "@/lib/ib-call-engine";

type TabKey = "tts" | "stt" | "call" | "perai";

const PROVIDER_META: Record<IbCallProvider, { label: string; epHint: string; keyHint: string; modelHint: string; voiceHint: string; gid?: boolean }> = {
    oai: { label: "OpenAI 兼容接口（/audio/speech）", epHint: "留空默认 OpenAI；如 https://api.openai.com/v1", keyHint: "sk-…", modelHint: "tts-1 / gpt-4o-mini-tts …", voiceHint: "alloy / nova / shimmer …" },
    el: { label: "ElevenLabs", epHint: "留空默认 https://api.elevenlabs.io", keyHint: "xi-api-key", modelHint: "eleven_multilingual_v2 / eleven_v3 / eleven_v4 …", voiceHint: "voice_id（必填）" },
    mm: { label: "MiniMax", epHint: "留空默认 https://api.minimax.chat", keyHint: "Bearer Key", modelHint: "speech-02-turbo …", voiceHint: "female-shaonv …", gid: true },
    az: { label: "Azure 语音（SSML）", epHint: "区域端点，如 https://eastasia.tts.speech.microsoft.com", keyHint: "订阅密钥", modelHint: "", voiceHint: "zh-CN-XiaoxiaoNeural …" },
    ali: { label: "阿里云 DashScope（千问 TTS）", epHint: "留空默认 https://dashscope.aliyuncs.com", keyHint: "DashScope Key", modelHint: "qwen-tts", voiceHint: "Cherry / Ethan …" },
    doubao: { label: "豆包（火山引擎）", epHint: "留空默认 https://openspeech.bytedance.com", keyHint: "appid:access_token", modelHint: "volcano_tts（cluster）", voiceHint: "voice_type（必填）" },
};

const PROVIDER_ORDER: IbCallProvider[] = ["oai", "el", "mm", "az", "ali", "doubao"];

const TTS_MODE_OPTIONS: { value: IbCallTtsMode; label: string }[] = [
    { value: "sys", label: "系统语音" },
    { value: "cloud", label: "云端音色" },
    { value: "off", label: "仅字幕" },
];

const LANG_OPTIONS: { value: IbCallLang; label: string }[] = [
    { value: "", label: "中文（默认）" },
    { value: "en", label: "英语" },
    { value: "ja", label: "日语" },
    { value: "ko", label: "韩语" },
];

const STT_MODEL_PRESETS = [
    { value: "whisper-1", label: "whisper-1（OpenAI 兼容）" },
    { value: "gpt-4o-transcribe", label: "gpt-4o-transcribe" },
    { value: "gpt-4o-mini-transcribe", label: "gpt-4o-mini-transcribe" },
    { value: "FunAudioLLM/SenseVoiceSmall", label: "SenseVoice Small（硅基流动等）" },
    { value: "qwen-audio-asr", label: "qwen-audio-asr（百炼原生）" },
    { value: "qwen3-asr-flash", label: "qwen3-asr-flash（百炼 chat 音频）" },
    { value: "qwen3-omni-flash", label: "qwen3-omni-flash（带情绪/声音）" },
];

/** 听写服务商一键预设：点一下同时填好 Endpoint 与模型，只需再填该家的 API Key */
const STT_PROVIDER_PRESETS: { label: string; endpoint: string; model: string }[] = [
    { label: "硅基流动 SiliconFlow", endpoint: "https://api.siliconflow.cn/v1", model: "FunAudioLLM/SenseVoiceSmall" },
    { label: "阿里百炼 · Qwen3-ASR", endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen3-asr-flash" },
    { label: "OpenAI 官方", endpoint: "https://api.openai.com/v1", model: "gpt-4o-mini-transcribe" },
];

type TtsValue = {
    tts: IbCallTtsMode;
    sysVoice: string;
    provider: IbCallProvider;
    ep: string;
    key: string;
    gid: string;
    model: string;
    voice: string;
    rate: number;
    vol: number;
};

const panelOverlayStyle: CSSProperties = {
    position: "absolute",
    inset: 0,
    zIndex: 200,
    pointerEvents: "auto",
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-end",
    background: "rgba(8,14,26,0.5)",
    backdropFilter: "blur(3px)",
    WebkitBackdropFilter: "blur(3px)",
};

const sheetStyle: CSSProperties = {
    background: "var(--c-panel, #ffffff)",
    color: "var(--c-text-title, #111827)",
    borderRadius: "20px 20px 0 0",
    maxHeight: "88%",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    boxShadow: "0 -14px 44px rgba(0,0,0,0.32)",
};

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-1">
            <label className="menu-desc ml-1">{label}</label>
            {children}
            {hint ? <span className="menu-desc ml-1 opacity-80" style={{ fontSize: 11.5, lineHeight: 1.5 }}>{hint}</span> : null}
        </div>
    );
}

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
    return (
        <div className="flex items-center justify-between gap-3 py-1.5">
            <div className="flex flex-col min-w-0">
                <span className="menu-label font-medium">{label}</span>
                {hint ? <span className="menu-desc" style={{ fontSize: 11.5, lineHeight: 1.5 }}>{hint}</span> : null}
            </div>
            <Toggle checked={checked} onChange={onChange} />
        </div>
    );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
    return (
        <div className="flex gap-1.5 p-1 rounded-xl" style={{ background: "rgba(120,140,170,0.14)" }}>
            {options.map(opt => {
                const active = opt.value === value;
                return (
                    <button
                        key={opt.value || "none"}
                        type="button"
                        onClick={() => onChange(opt.value)}
                        className="flex-1 rounded-lg py-1.5 text-[12.5px] font-medium transition-colors"
                        style={{
                            background: active ? "var(--c-panel, #fff)" : "transparent",
                            color: active ? "var(--c-text-title, #111827)" : "var(--c-text-secondary, #6b7280)",
                            boxShadow: active ? "0 2px 8px rgba(20,40,80,0.14)" : "none",
                            border: "none",
                        }}
                    >
                        {opt.label}
                    </button>
                );
            })}
        </div>
    );
}

function TtsFields({ value, onChange, voices }: { value: TtsValue; onChange: (patch: Partial<TtsValue>) => void; voices: SpeechSynthesisVoice[] }) {
    const meta = PROVIDER_META[value.provider] || PROVIDER_META.oai;
    const sysVoices = voices.filter(v => /zh|cmn|yue/i.test(v.lang || "") || !v.lang);
    return (
        <div className="flex flex-col gap-3">
            <Field label="朗读方式">
                <Segmented value={value.tts} options={TTS_MODE_OPTIONS} onChange={v => onChange({ tts: v })} />
            </Field>

            {value.tts === "off" && (
                <div className="menu-desc ml-1" style={{ fontSize: 12 }}>只显示字幕，不发声。</div>
            )}

            {value.tts === "sys" && (
                <Field label="系统音色" hint="用浏览器/系统自带的语音合成（免费、离线；音色取决于设备）。">
                    <select className="ui-select" value={value.sysVoice || ""} onChange={e => onChange({ sysVoice: e.target.value })}>
                        <option value="">自动（推荐）</option>
                        {value.sysVoice && !sysVoices.some(v => v.voiceURI === value.sysVoice || v.name === value.sysVoice) && (
                            <option value={value.sysVoice}>{value.sysVoice}</option>
                        )}
                        {sysVoices.map(v => (
                            <option key={v.voiceURI || v.name} value={v.voiceURI || v.name}>{v.name}（{v.lang}）</option>
                        ))}
                    </select>
                </Field>
            )}

            {value.tts === "cloud" && (
                <>
                    <Field label="服务商">
                        <select className="ui-select" value={value.provider} onChange={e => onChange({ provider: e.target.value as IbCallProvider })}>
                            {PROVIDER_ORDER.map(p => (
                                <option key={p} value={p}>{PROVIDER_META[p].label}</option>
                            ))}
                        </select>
                    </Field>
                    <Field label="Endpoint（接口地址）">
                        <Input type="text" value={value.ep || ""} onChange={e => onChange({ ep: e.target.value })} placeholder={meta.epHint} />
                    </Field>
                    <Field label="API Key">
                        <Input type="password" value={value.key || ""} onChange={e => onChange({ key: e.target.value })} placeholder={meta.keyHint} />
                    </Field>
                    {meta.gid && (
                        <Field label="GroupId">
                            <Input type="text" value={value.gid || ""} onChange={e => onChange({ gid: e.target.value })} placeholder="MiniMax GroupId（可选）" />
                        </Field>
                    )}
                    {value.provider !== "az" && (
                        <Field label="模型" hint={value.provider === "el" ? "v3 / v4 支持句中声音标记（【笑】【叹气】等）与更细的语气演出。" : undefined}>
                            <Input type="text" value={value.model || ""} onChange={e => onChange({ model: e.target.value })} placeholder={meta.modelHint || "模型 ID"} />
                        </Field>
                    )}
                    <Field label="音色（Voice）">
                        <Input type="text" value={value.voice || ""} onChange={e => onChange({ voice: e.target.value })} placeholder={meta.voiceHint} />
                    </Field>
                    {value.provider === "az" && (
                        <div className="menu-desc ml-1" style={{ fontSize: 11.5 }}>Azure 的音色名自带语言（如 zh-CN-XiaoxiaoNeural），模型无需填写。</div>
                    )}
                </>
            )}

            <Field label={`语速 ${Number(value.rate || 1).toFixed(2)}×`}>
                <input
                    type="range" min={0.5} max={2} step={0.05}
                    value={Math.max(0.5, Math.min(2, Number(value.rate) || 1))}
                    onChange={e => onChange({ rate: Number(e.target.value) })}
                    className="w-full accent-black"
                />
            </Field>
            <Field label={`音量 ${Math.round((Number(value.vol) || 1) * 100)}%`}>
                <input
                    type="range" min={0.1} max={1} step={0.05}
                    value={Math.max(0.1, Math.min(1, Number(value.vol) || 1))}
                    onChange={e => onChange({ vol: Number(e.target.value) })}
                    className="w-full accent-black"
                />
            </Field>
        </div>
    );
}

export function IbCallSettingsPanel({ characterId, characterName, onClose, initialTab = "tts" }: { characterId?: string; characterName?: string; onClose: () => void; initialTab?: TabKey }) {
    const [settings, setSettings] = useState<IbCallSettings>(() => loadIbCallSettings());
    const [stt, setStt] = useState<IbCallSttSettings>(() => loadIbSttSettings());
    const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
    const [tab, setTab] = useState<TabKey>(initialTab);
    const [notice, setNotice] = useState("");
    const [micProbe, setMicProbe] = useState<IbMicProbe | null>(null);
    const [micBusy, setMicBusy] = useState(false);
    const [sttTest, setSttTest] = useState<IbSttTestResult | null>(null);
    const [sttTesting, setSttTesting] = useState(false);

    useEffect(() => {
        const load = () => {
            try { setVoices(window.speechSynthesis ? (window.speechSynthesis.getVoices() || []) : []); } catch { /* ignore */ }
        };
        load();
        try { window.speechSynthesis?.addEventListener?.("voiceschanged", load); } catch { /* ignore */ }
        return () => { try { window.speechSynthesis?.removeEventListener?.("voiceschanged", load); } catch { /* ignore */ } };
    }, []);

    // 面板打开期间外部改了设置（例如别处保存）→ 同步
    useEffect(() => {
        const onUpdated = () => { setSettings(loadIbCallSettings()); setStt(loadIbSttSettings()); };
        window.addEventListener("ib-call-settings-updated", onUpdated);
        return () => window.removeEventListener("ib-call-settings-updated", onUpdated);
    }, []);

    const patch = (p: Partial<IbCallSettings>) => setSettings(prev => saveIbCallSettings({ ...prev, ...p }));
    const patchStt = (p: Partial<IbCallSttSettings>) => setStt(prev => saveIbSttSettings({ ...prev, ...p }));

    const perRaw: IbCallPerApi = (characterId && settings.perApi[characterId]) || {};
    const perEnabled = characterId ? isIbCallPerApiEnabled(settings, characterId) : false;
    const patchPer = (p: Partial<IbCallPerApi>) => {
        if (!characterId) return;
        setSettings(prev => saveIbCallSettings({
            ...prev,
            perApi: { ...prev.perApi, [characterId]: { ...(prev.perApi[characterId] || {}), ...p } },
        }));
    };
    const perValue: TtsValue = {
        tts: perRaw.tts === "cloud" || perRaw.tts === "off" ? perRaw.tts : "sys",
        sysVoice: String(perRaw.sysVoice || ""),
        provider: PROVIDER_ORDER.includes(perRaw.provider as IbCallProvider) ? (perRaw.provider as IbCallProvider) : "oai",
        ep: String(perRaw.ep || ""), key: String(perRaw.key || ""), gid: String(perRaw.gid || ""),
        model: String(perRaw.model || ""), voice: String(perRaw.voice || ""),
        rate: Number(perRaw.rate) || 1, vol: perRaw.vol != null ? (Number(perRaw.vol) || 1) : (Number(settings.vol) || 1),
    };
    const perToneValue = perRaw.tone === undefined || perRaw.tone === null ? "" : (perRaw.tone ? "1" : "0");

    const handleTest = () => {
        const api = getIbCallApi();
        if (!api) {
            setNotice("通话引擎还没加载——先拨一通电话或刷新页面再试听");
            return;
        }
        setNotice("");
        try {
            const eff = api.callEffMerge(settings, characterId);
            void api.test(eff);
        } catch (err) {
            setNotice("试听失败：" + (err instanceof Error ? err.message : String(err)));
        }
    };

    const handleMicProbe = async () => {
        if (micBusy) return;
        setMicBusy(true);
        setMicProbe(null);
        try {
            setMicProbe(await probeIbCallMicrophone());
        } catch (err) {
            setMicProbe({
                secure: typeof window !== "undefined" && window.isSecureContext === true,
                hasMediaDevices: typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia,
                permission: "unknown", ok: false,
                error: err instanceof Error ? err.message : String(err),
                hint: "自检过程出错，可重启 App 后再试；若一直失败，清除本 App 数据（先导出备份）后重新授权麦克风。",
            });
        } finally {
            setMicBusy(false);
        }
    };

    /** 实时显示按当前填写会真正 POST 到的地址；地址不是 http(s) 或指向本站时给出红字原因 */
    const sttResolved = resolveIbSttPostUrl(stt.endpoint, stt.model);

    const handleSttTest = async () => {
        if (sttTesting) return;
        setSttTesting(true);
        setSttTest(null);
        try {
            setSttTest(await testIbSttConnection(stt));
        } catch (err) {
            setSttTest({ ok: false, url: sttResolved.url, detail: "测试出错：" + (err instanceof Error ? err.message : String(err)) });
        } finally {
            setSttTesting(false);
        }
    };

    const tabs: { key: TabKey; label: string }[] = [
        { key: "tts", label: "朗读" },
        { key: "stt", label: "听写" },
        { key: "call", label: "通话" },
    ];
    if (characterId) tabs.push({ key: "perai", label: "专属声音" });

    return (
        <div style={panelOverlayStyle} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
            <div style={sheetStyle} role="dialog" aria-label="IB 语音通话设置">
                {/* 头部 */}
                <div className="flex items-center justify-between px-4 pt-3.5 pb-2" style={{ flexShrink: 0 }}>
                    <div className="flex flex-col">
                        <span className="ts-16 font-semibold">IB 语音通话{characterName ? ` · ${characterName}` : ""}</span>
                        <span className="menu-desc" style={{ fontSize: 11.5 }}>语音识别、朗读音色、语音打断、语气与心跳</span>
                    </div>
                    <button type="button" onClick={onClose} className="ui-icon-btn" aria-label="关闭">
                        <X size={18} />
                    </button>
                </div>

                {/* 标签 */}
                <div className="flex gap-1 px-4 pb-2" style={{ flexShrink: 0 }}>
                    {tabs.map(t => {
                        const active = t.key === tab;
                        return (
                            <button
                                key={t.key}
                                type="button"
                                onClick={() => setTab(t.key)}
                                className="px-3 py-1.5 rounded-full text-[12.5px] font-medium"
                                style={{
                                    border: "none",
                                    background: active ? "var(--c-text-title, #111827)" : "rgba(120,140,170,0.14)",
                                    color: active ? "var(--c-panel, #fff)" : "var(--c-text-secondary, #6b7280)",
                                }}
                            >
                                {t.label}
                            </button>
                        );
                    })}
                </div>

                {/* 内容 */}
                <div className="hide-scrollbar px-4 pb-5" style={{ overflowY: "auto", flex: 1, minHeight: 0 }}>
                    {tab === "tts" && (
                        <div className="flex flex-col gap-3">
                            <TtsFields
                                value={{
                                    tts: settings.tts, sysVoice: settings.sysVoice, provider: settings.provider, ep: settings.ep, key: settings.key,
                                    gid: settings.gid, model: settings.model, voice: settings.voice, rate: settings.rate, vol: settings.vol,
                                }}
                                onChange={p => patch(p)}
                                voices={voices}
                            />
                            <div className="flex flex-col gap-2 mt-1">
                                <button type="button" className="ui-btn ui-btn-primary w-full" onClick={handleTest}>
                                    <Play size={15} /> 试听一句
                                </button>
                                {notice ? <span className="menu-desc ml-1 text-red-500">{notice}</span> : null}
                                <span className="menu-desc ml-1" style={{ fontSize: 11.5, lineHeight: 1.55 }}>
                                    通话里 TA 的回复会逐句朗读；你开口约 0.4 秒即可打断（可在「通话」里关）。云端口径与 IB 机一致：OpenAI 兼容 / ElevenLabs / MiniMax / Azure / 阿里云 / 豆包。
                                </span>
                            </div>
                        </div>
                    )}

                    {tab === "stt" && (
                        <div className="flex flex-col gap-3">
                            <div className="flex flex-col gap-1.5">
                                <span className="menu-desc ml-1">快速选用服务商（只填 Endpoint 与模型，还差一个该家的 API Key）</span>
                                <div className="flex flex-wrap gap-1.5">
                                    {STT_PROVIDER_PRESETS.map(p => {
                                        const active = stt.endpoint.trim().replace(/\/+$/, "") === p.endpoint && stt.model.trim() === p.model;
                                        return (
                                            <button
                                                key={p.label}
                                                type="button"
                                                onClick={() => { patchStt({ endpoint: p.endpoint, model: p.model }); setSttTest(null); }}
                                                className="px-2.5 py-1 rounded-full text-[11.5px]"
                                                style={{
                                                    border: "1px solid rgba(120,140,170,0.3)",
                                                    background: active ? "rgba(111,147,194,0.22)" : "transparent",
                                                    color: "inherit",
                                                }}
                                            >
                                                {p.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                            <Field label="接口地址（Endpoint）" hint="填服务商 API 的根地址（https:// 开头），不是这个手机应用的网址。OpenAI 兼容走 /audio/transcriptions；百炼千问模型会自动切到对应接口。留空默认 OpenAI。">
                                <Input type="text" value={stt.endpoint} onChange={e => { patchStt({ endpoint: e.target.value }); setSttTest(null); }} placeholder="https://api.openai.com/v1" />
                            </Field>
                            <Field label="API Key">
                                <Input type="password" value={stt.apiKey} onChange={e => patchStt({ apiKey: e.target.value })} placeholder="语音转写密钥（sk-…）" />
                            </Field>
                            <Field label="识别模型">
                                <Input type="text" value={stt.model} onChange={e => patchStt({ model: e.target.value })} placeholder="whisper-1" />
                            </Field>
                            <div className="flex flex-wrap gap-1.5">
                                {STT_MODEL_PRESETS.map(p => (
                                    <button
                                        key={p.value}
                                        type="button"
                                        onClick={() => patchStt({ model: p.value })}
                                        className="px-2.5 py-1 rounded-full text-[11.5px]"
                                        style={{
                                            border: "1px solid rgba(120,140,170,0.3)",
                                            background: stt.model === p.value ? "rgba(111,147,194,0.22)" : "transparent",
                                            color: "inherit",
                                        }}
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>
                            <div
                                className="flex flex-col gap-1.5"
                                style={{ padding: "10px 12px", borderRadius: 12, background: "rgba(120,140,170,0.10)", border: "1px solid rgba(120,140,170,0.22)" }}
                            >
                                <span className="ts-13 font-medium">实际请求地址（通话里识别就发到这里）</span>
                                <code style={{ fontSize: 11.5, lineHeight: 1.55, wordBreak: "break-all", opacity: sttResolved.ok ? 0.9 : 0.55 }}>
                                    {sttResolved.ok ? `POST ${sttResolved.url}` : "（地址无效，不会发起请求）"}
                                </code>
                                {!sttResolved.ok && sttResolved.error ? (
                                    <span style={{ fontSize: 11.5, lineHeight: 1.55, color: "#dc2626", fontWeight: 600 }}>{sttResolved.error}</span>
                                ) : null}
                                <div className="flex items-center gap-2 mt-1">
                                    <button type="button" className="ui-btn" onClick={() => void handleSttTest()} disabled={sttTesting}>
                                        <Mic size={14} /> {sttTesting ? "录音测试中（约 4 秒，请说句话）…" : "测试识别（录 4 秒）"}
                                    </button>
                                </div>
                                {sttTest ? (
                                    <span style={{ fontSize: 11.5, lineHeight: 1.6, color: sttTest.ok ? "#16a34a" : "#dc2626", fontWeight: 600, wordBreak: "break-word" }}>
                                        {sttTest.ok ? "✓ " : "✗ "}{sttTest.detail}
                                    </span>
                                ) : null}
                            </div>
                            <SwitchRow
                                label="语气声音与情绪（富转写）"
                                hint="让识别模型顺带标出【声音】（笑/叹气/咳嗽…）与【情绪】；SenseVoice / Omni 的原生标签也会解析，配合声学分析更懂语气。"
                                checked={stt.rich}
                                onChange={v => patchStt({ rich: v })}
                            />
                            <div className="menu-desc ml-1" style={{ fontSize: 11.5, lineHeight: 1.55 }}>
                                没有配置识别 Key 时，通话会转成「打字」模式（只说话不出声的对方仍能听见，但听不见你说话）。
                                声学语气分析（情绪倾向 / 语速 / 音量 / 停顿 / 基频）在本机完成，不需要额外配置。
                            </div>
                        </div>
                    )}

                    {tab === "call" && (
                        <div className="flex flex-col gap-3">
                            <div className="flex flex-col gap-2" style={{ padding: "10px 12px", borderRadius: 12, background: "rgba(120,140,170,0.10)", border: "1px solid rgba(120,140,170,0.22)" }}>
                                <div className="flex items-center justify-between">
                                    <span className="ts-14 font-medium">麦克风自检</span>
                                    <button type="button" className="ui-btn" onClick={() => void handleMicProbe()} disabled={micBusy}>
                                        <Mic size={14} /> {micBusy ? "检测中…" : "检测麦克风"}
                                    </button>
                                </div>
                                {micProbe ? (
                                    <div className="flex flex-col gap-1" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
                                        <span>安全上下文(HTTPS)：{micProbe.secure ? "✓ 是" : "✗ 否"}　·　getUserMedia：{micProbe.hasMediaDevices ? "✓ 可用" : "✗ 不可用"}　·　权限：{micProbe.permission}</span>
                                        <span style={{ color: micProbe.ok ? "#16a34a" : "#dc2626", fontWeight: 600 }}>
                                            {micProbe.ok ? "✓ 麦克风已能打开（探测后已立即释放）" : `✗ 打不开麦克风${micProbe.error ? `：${micProbe.error}` : ""}`}
                                        </span>
                                        <span className="menu-desc" style={{ fontSize: 11.5, lineHeight: 1.6 }}>{micProbe.hint}</span>
                                    </div>
                                ) : (
                                    <span className="menu-desc" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
                                        安卓壳里首次拨号会弹系统的「录制音频」授权框，点「仅在使用时允许」即可。若当时闪退或点了拒绝，WebView 可能把本站点记成永久拒绝，之后不再弹窗——这时要在系统设置里清除本 App 数据（或重装 APK）才能重新授权，清数据前记得先导出备份。若已授权仍报 NotReadableError，先确认 APK 是 1.0.30 或更新版本（旧壳缺 MODIFY_AUDIO_SETTINGS，Android 15+/17 上会起不来音频输入）。通话进行中不要点检测——那时麦克风正被通话占用，属于正常现象。
                                    </span>
                                )}
                            </div>
                            <SwitchRow
                                label="语音打断"
                                hint="TA 说话时你直接开口（约 0.4 秒）就能打断，并作废还没说完的回复。"
                                checked={settings.bargein !== false}
                                onChange={v => patch({ bargein: v })}
                            />
                            <SwitchRow
                                label="语气标记"
                                hint="让 TA 每句开头标【语气：X】（18 种），云端音色按语气调音色/情绪；ElevenLabs v3/v4 还能插句中声音。标记只给合成端，不显示也不念出来。"
                                checked={settings.tone !== false}
                                onChange={v => patch({ tone: v })}
                            />
                            <SwitchRow
                                label="通话心跳（主动开口）"
                                hint="电话没挂断但安静了一阵，TA 会主动找话说。"
                                checked={settings.hb === true}
                                onChange={v => patch({ hb: v })}
                            />
                            {settings.hb === true && (
                                <Field label={`安静多久后主动开口：${Math.round(Number(settings.hbSec) || 45)} 秒`} hint="20–600 秒；实际会带一点随机抖动，不会像定时器。">
                                    <input
                                        type="range" min={20} max={120} step={5}
                                        value={Math.max(20, Math.min(120, Number(settings.hbSec) || 45))}
                                        onChange={e => patch({ hbSec: Number(e.target.value) })}
                                        className="w-full accent-black"
                                    />
                                </Field>
                            )}
                            <Field label="外语模式" hint="选了外语后，通话里 TA 会用该语言说（用 <ibsay> 包住要说的话），适合练口语。">
                                <select className="ui-select" value={settings.lang || ""} onChange={e => patch({ lang: e.target.value as IbCallLang })}>
                                    {LANG_OPTIONS.map(o => <option key={o.value || "zh"} value={o.value}>{o.label}</option>)}
                                </select>
                            </Field>
                            <div className="menu-desc ml-1" style={{ fontSize: 11.5, lineHeight: 1.55 }}>
                                通话界面左上角 ⚙ 随时回到这里；通话中点左上角「收起」会缩成悬浮胶囊，通话不中断。
                            </div>
                        </div>
                    )}

                    {tab === "perai" && characterId && (
                        <div className="flex flex-col gap-3">
                            <SwitchRow
                                label={`为「${characterName || "TA"}」单独使用一套声音`}
                                hint="开启后，只有和 TA 通话时用下面这套朗读设置（其他角色仍用全局设置）。"
                                checked={perEnabled}
                                onChange={v => patchPer({ use: v ? 1 : 0 })}
                            />
                            {perEnabled && (
                                <>
                                    <TtsFields value={perValue} onChange={p => patchPer(p)} voices={voices} />
                                    <Field label="语气标记（TA 专属）">
                                        <select className="ui-select" value={perToneValue} onChange={e => {
                                            const v = e.target.value;
                                            patchPer({ tone: v === "" ? undefined : v === "1" ? 1 : 0 });
                                        }}>
                                            <option value="">跟随全局（{settings.tone !== false ? "开" : "关"}）</option>
                                            <option value="1">开</option>
                                            <option value="0">关</option>
                                        </select>
                                    </Field>
                                    <Field label="外语模式（TA 专属）">
                                        <select className="ui-select" value={(perRaw.lang as string) || ""} onChange={e => patchPer({ lang: e.target.value as IbCallLang })}>
                                            <option value="">跟随全局（{LANG_OPTIONS.find(o => o.value === settings.lang)?.label || "中文（默认）"}）</option>
                                            <option value="en">英语</option>
                                            <option value="ja">日语</option>
                                            <option value="ko">韩语</option>
                                        </select>
                                    </Field>
                                </>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
