"use client";

// 通话「免提持续听」——从 ib 机（InternalBeyond-Mobile）移植的 VAD 方案。
//
// 替代安卓「按住说话」：进通话后一直开麦（回声消除/降噪/自动增益全开），
// 用 WebAudio 采集 + RMS 电平喂 VAD 状态机，用户说完自动截出这段音频，
// 编码成 WAV 送去云端转写。AI 正在说话时继续监听，用户连续开口约 0.42s
// 触发「语音打断」（barge-in），由调用方停播/停生成。
//
// 核心逻辑对应 ib index.html：
//   openCall 采集链 L33926-L33948、onAudio L33992-L34027、
//   finishUtter L34028-L34060、_ibcVadStep/_ibcResample/_ibcWavEncode L33517-L33596。

import { useEffect, useRef } from "react";
import { resolveCloudSttConfig, transcribeAudioBlob, type CloudSttConfig } from "@/lib/stt-cloud";

const SR = 16000;                 // 识别采样率（与 ib 一致）
const RING_MAX = SR * 60;         // 环形缓冲上限 60s（与 ib 一致）
const BARGE_MS = 420;             // 打断所需连续开口时长
const TRANSCRIBE_MIN_MS = 320;    // 短于这个时长视为误触丢弃（VAD 内部判）

export type HandsfreeState = "idle" | "listening" | "recording" | "transcribing" | "failed";

export type UseCallHandsfreeOptions = {
    /** 角色绑定（用于解析云端识别配置） */
    characterId?: string;
    /** 是否允许监听（如通话已接通且未静音、非文字模式） */
    enabled: () => boolean;
    /** 用户正在说话（VAD 起点已确定） */
    onUserSpeechStart?: () => void;
    /** 用户说完，进入识别 */
    onUserSpeechEnd?: () => void;
    /** 识别成功，text 非空 */
    onTranscript: (text: string) => void;
    /** 没识别到内容 / 失败 / 误触丢弃，UI 回到待命 */
    onIdle?: () => void;
    /** 出错（识别失败/麦克风权限被拒等），message 为可直接展示的中文提示 */
    onError?: (message: string) => void;
    /** AI 播报期间用户开口达到打断阈值 */
    onBargeIn?: () => void;
    /** AI 正在播报（供打断检测判断当前状态） */
    isAISpeaking: () => boolean;
};

export type CallHandsfreeHandle = {
    state: HandsfreeState;
    /** 当前是否处于免提监听（供 UI 展示） */
    activeRef: React.RefObject<boolean>;
    /** 开始监听（麦克风打开后处于校准态，~16 帧后可用） */
    start: () => void;
    /** 手动停止（挂断/静音时调）；stop 后可重新 start */
    stop: () => void;
    /** 麦克风实时电平（0~1 平滑值），供波形/音量动画 */
    micLevelRef: React.MutableRefObject<number>;
};

type VadState = { cal: boolean; calN: number; noise: number; voiced: boolean; voMs: number; siMs: number };

// ── ib 纯函数区移植 ────────────────────────────────

function ibResample(f32: Float32Array, srcRate: number, dstRate: number): Int16Array {
    const n = Math.max(1, Math.round(f32.length * dstRate / srcRate));
    const out = new Int16Array(n);
    const step = (f32.length - 1) / Math.max(1, n - 1);
    for (let i = 0; i < n; i++) {
        const p = i * step;
        const i0 = Math.floor(p);
        const i1 = Math.min(f32.length - 1, i0 + 1);
        const t = p - i0;
        let v = f32[i0] * (1 - t) + f32[i1] * t;
        v = Math.max(-1, Math.min(1, v));
        out[i] = v < 0 ? v * 0x8000 : v * 0x7FFF;
    }
    return out;
}

function ibWavEncode(chunks: Int16Array[], rate: number): ArrayBuffer {
    let n = 0;
    for (const c of chunks) n += c.length;
    const buf = new ArrayBuffer(44 + n * 2);
    const dv = new DataView(buf);
    const ws = (off: number, s: string) => { for (let k = 0; k < s.length; k++) dv.setUint8(off + k, s.charCodeAt(k)); };
    ws(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); ws(8, "WAVE"); ws(12, "fmt ");
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    ws(36, "data"); dv.setUint32(40, n * 2, true);
    let off = 44;
    for (const c of chunks) for (let j = 0; j < c.length; j++) { dv.setInt16(off, c[j], true); off += 2; }
    return buf;
}

function ibVadStep(st: VadState, rms: number, ms: number): "" | "start" | "end" | "drop" {
    if (!st.cal) {
        st.calN += 1;
        st.noise = st.noise * 0.9 + rms * 0.1;
        if (st.calN >= 16) { st.cal = true; st.noise = Math.max(0.002, st.noise); }
        return "";
    }
    if (rms < Math.max(st.noise * 1.5, 0.004)) st.noise = st.noise * 0.995 + rms * 0.005;
    const thS = Math.max(st.noise * 3.2, 0.012), thK = Math.max(st.noise * 2.0, 0.008);
    if (!st.voiced) {
        if (rms > thS) { st.voiced = true; st.voMs = ms; st.siMs = 0; return "start"; }
        return "";
    }
    if (rms > thK) { st.voMs += ms; st.siMs = 0; } else { st.siMs += ms; }
    if (st.siMs >= 700 || st.voMs + st.siMs >= 45000) {
        const ok = st.voMs >= TRANSCRIBE_MIN_MS;
        st.voiced = false; st.voMs = 0; st.siMs = 0;
        return ok ? "end" : "drop";
    }
    return "";
}

// ── Hook ────────────────────────────────────────────

export function useCallHandsfree(options: UseCallHandsfreeOptions): CallHandsfreeHandle {
    const optionsRef = useRef(options);
    optionsRef.current = options;

    const activeRef = useRef(false);
    const ctxRef = useRef<AudioContext | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const procRef = useRef<ScriptProcessorNode | null>(null);
    const gainRef = useRef<GainNode | null>(null);

    const ringRef = useRef<Int16Array[]>([]);
    const ringSamplesRef = useRef(0);
    const utterStartRef = useRef(-1);
    const vadRef = useRef<VadState>({ cal: false, calN: 0, noise: 0.006, voiced: false, voMs: 0, siMs: 0 });
    const bargeMsRef = useRef(0);
    const busyRef = useRef(false);   // 识别期间暂停 VAD 采集，防把下一轮录混
    // 平滑后的麦克风电平（0~1），供 UI 波形动画读取
    const micLevelRef = useRef(0);

    const stop = () => {
        activeRef.current = false;
        busyRef.current = false;
        try { procRef.current && (procRef.current.onaudioprocess = null); } catch { /* ignore */ }
        try { procRef.current?.disconnect(); } catch { /* ignore */ }
        try { gainRef.current?.disconnect(); } catch { /* ignore */ }
        try { streamRef.current?.getTracks().forEach(t => t.stop()); } catch { /* ignore */ }
        procRef.current = null; gainRef.current = null; streamRef.current = null;
        try { ctxRef.current?.close(); } catch { /* ignore */ }
        ctxRef.current = null;
        ringRef.current = []; ringSamplesRef.current = 0; utterStartRef.current = -1;
        vadRef.current = { cal: false, calN: 0, noise: 0.006, voiced: false, voMs: 0, siMs: 0 };
        bargeMsRef.current = 0;
        micLevelRef.current = 0;
    };

    useEffect(() => () => stop(), []);

    const start = () => {
        void startAsync();
    };

    const startAsync = async () => {
        if (activeRef.current) return;
        const opts = optionsRef.current;
        let config: CloudSttConfig | null = null;
        try { config = resolveCloudSttConfig(opts.characterId); } catch { config = null; }
        if (!config) { optionsRef.current.onIdle?.(); return; }

        try {
            const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
            if (ctx.state === "suspended") await ctx.resume();
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            });
            const srcNode = ctx.createMediaStreamSource(stream);
            const proc = ctx.createScriptProcessor(2048, 1, 1);
            const muteGain = ctx.createGain();
            muteGain.gain.value = 0; // ScriptProcessor 必须接 destination 才会跑，增益 0 防自听
            srcNode.connect(proc);
            proc.connect(muteGain);
            muteGain.connect(ctx.destination);

            ctxRef.current = ctx; streamRef.current = stream; procRef.current = proc; gainRef.current = muteGain;
            ringRef.current = []; ringSamplesRef.current = 0; utterStartRef.current = -1;
            vadRef.current = { cal: false, calN: 0, noise: 0.006, voiced: false, voMs: 0, siMs: 0 };
            bargeMsRef.current = 0;
            activeRef.current = true;

            proc.onaudioprocess = (e: AudioProcessingEvent) => {
                const o = optionsRef.current;
                if (!activeRef.current) return;
                let f: Float32Array;
                try { f = e.inputBuffer.getChannelData(0); } catch { return; }
                let s = 0;
                for (let i = 0; i < f.length; i++) { const v = f[i]; s += v * v; }
                const rms = Math.sqrt(s / f.length);
                // 平滑电平：映射到 0~1（放大 8 倍再截断），供波形动画
                micLevelRef.current = micLevelRef.current * 0.7 + Math.min(1, rms * 8) * 0.3;
                const frameMs = f.length / ctx.sampleRate * 1000;
                const seg = ibResample(f, ctx.sampleRate, SR);

                const ring = ringRef.current;
                ring.push(seg);
                ringSamplesRef.current += seg.length;
                while (ringSamplesRef.current > RING_MAX && ring.length > 1) {
                    ringSamplesRef.current -= ring[0].length;
                    ring.shift();
                    if (utterStartRef.current > 0) utterStartRef.current--;
                    else if (utterStartRef.current === 0) utterStartRef.current = 0;
                }

                // AI 正在说话：只做打断检测（回声消除已开；ib 的 0.42s 连续开口阈值）
                if (o.isAISpeaking()) {
                    if (rms > Math.max(vadRef.current.noise * 6, 0.035)) bargeMsRef.current += frameMs;
                    else bargeMsRef.current = Math.max(0, bargeMsRef.current - frameMs * 2);
                    if (bargeMsRef.current >= BARGE_MS) {
                        bargeMsRef.current = 0;
                        o.onBargeIn?.();
                    }
                    return;
                }
                bargeMsRef.current = 0;
                if (busyRef.current) { // 识别/发送中，不采集新语句
                    vadRef.current.voiced = false; vadRef.current.voMs = 0; vadRef.current.siMs = 0;
                    utterStartRef.current = -1;
                    return;
                }

                const act = ibVadStep(vadRef.current, rms, frameMs);
                if (act === "start") {
                    // 起点回拨约 0.35s，别吃掉第一个字
                    const back = Math.round(SR * 0.35);
                    let idx = ring.length - 1, acc = 0;
                    while (idx > 0 && acc < back) { acc += ring[idx].length; idx--; }
                    utterStartRef.current = idx;
                    o.onUserSpeechStart?.();
                } else if (act === "end") {
                    const st0 = utterStartRef.current;
                    utterStartRef.current = -1;
                    if (st0 >= 0) void finishUtter(st0);
                } else if (act === "drop") {
                    utterStartRef.current = -1;
                }
            };
        } catch (e) {
            // 麦克风不可用等：回到待命，并把具体原因告诉调用方
            stop();
            const msg = e instanceof DOMException
                ? (e.name === "NotAllowedError" ? "麦克风权限被拒绝，请在浏览器/App 设置里允许本页使用麦克风后重试"
                    : e.name === "NotFoundError" ? "未检测到可用麦克风设备"
                        : `麦克风打开失败：${e.message}`)
                : "麦克风打开失败，请检查设备后重试";
            optionsRef.current.onError?.(msg);
            optionsRef.current.onIdle?.();
        }
    };

    const finishUtter = async (st0: number) => {
        const o = optionsRef.current;
        const chunks = ringRef.current.slice(Math.max(0, st0));
        // 结尾静音少带一点 0.3s
        let drop = Math.round(SR * 0.3);
        while (drop > 0 && chunks.length) {
            const lastC = chunks[chunks.length - 1];
            if (lastC.length <= drop) { drop -= lastC.length; chunks.pop(); }
            else { chunks[chunks.length - 1] = lastC.subarray(0, lastC.length - drop); drop = 0; }
        }
        if (!chunks.length) { o.onIdle?.(); return; }

        let total = 0;
        for (const c of chunks) total += c.length;
        if (total < SR * (TRANSCRIBE_MIN_MS / 1000)) { o.onIdle?.(); return; }

        busyRef.current = true;
        o.onUserSpeechEnd?.();
        try {
            const blob = new Blob([ibWavEncode(chunks, SR)], { type: "audio/wav" });
            const config = resolveCloudSttConfig(o.characterId);
            if (!config) { o.onIdle?.(); return; }
            const text = await transcribeAudioBlob(blob, config);
            if (!activeRef.current) return;
            if (!text.trim()) { o.onIdle?.(); return; }
            o.onTranscript(text.trim());
        } catch (e) {
            if (activeRef.current) {
                o.onError?.(e instanceof Error ? e.message : "语音识别失败，请稍后重试");
                o.onIdle?.();
            }
        } finally {
            busyRef.current = false;
        }
    };

    return {
        state: "listening" as HandsfreeState,
        activeRef,
        start,
        stop,
        micLevelRef,
    };
}
