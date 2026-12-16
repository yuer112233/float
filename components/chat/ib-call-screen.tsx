"use client";

// IB 语音通话屏（单聊）。
//
// 界面与通话逻辑全部由 IB 通话引擎（public/ib-call/ib-call-engine.js）接管：
//   · 采集 / VAD / 语音打断 / 逐句朗读 / 多服务商 TTS / 富转写 STT / 声学语气 / 心跳 / 悬浮胶囊
// 本组件只做三件事：
//   1. 挂载引擎宿主 #float-ibcall-host（在手机壳内的通话层里，引擎界面是 absolute 铺满它）
//   2. 生命周期：来电响铃 → 接听 → api.open()；引擎挂断 → onEnd()；卸载时 api.end()
//   3. float 侧配套：通话留痕消息、turn-coordinator、铃声/振动、保活暂停、设置面板入口

import { useCallback, useEffect, useRef, useState } from "react";

import type { Character } from "@/lib/character-types";
import { loadChatMessages, pushChatMessage, type ChatSession } from "@/lib/chat-storage";
import { beginTurn, type TurnHandle } from "@/lib/turn-coordinator";
import { suspendKeepAliveForCall, resumeKeepAliveAfterCall } from "@/lib/use-weixin-bridge";
import { suspendBailoutsForCall } from "@/lib/push-bailout-client";
import { cancelFollowUp } from "@/lib/follow-up-service";
import { startIncomingCallVibration } from "@/lib/call-vibration";
import { useCallScreenSounds } from "@/lib/chat-sound";
import { resolveUserIdentity } from "@/lib/settings-storage";
import { installIbCallBridge, type IbCallBridgeHandle } from "@/lib/ib-call-bridge";
import { getIbCallApi, IB_CALL_OPEN_SETTINGS_EVENT, loadIbCallEngine, loadIbSttSettings } from "@/lib/ib-call-engine";
import { IbCallSettingsPanel } from "./ib-call-settings-panel";

type IbCallScreenProps = {
    session: ChatSession;
    character: Character;
    onEnd: () => void;
    initiator?: "user" | "character";
    minimized?: boolean;
    onMinimize?: () => void;
    onRestore?: () => void;
};

type Phase = "ringing" | "opening" | "active" | "ended";

function notifyMessagesUpdated(sessionId: string): void {
    try {
        window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
    } catch {
        /* ignore */
    }
}

function toastGlobal(message: string, kind: "success" | "error" | "info" = "info"): void {
    try {
        window.dispatchEvent(new CustomEvent("app-global-notice", { detail: { kind, message } }));
    } catch {
        /* ignore */
    }
}

export function IbCallScreen({ session, character, onEnd, initiator = "user" }: IbCallScreenProps) {
    const isIncoming = initiator === "character";
    const [phase, setPhase] = useState<Phase>(isIncoming ? "ringing" : "opening");
    const [showSettings, setShowSettings] = useState(false);
    const [settingsTab, setSettingsTab] = useState<"tts" | "stt" | "call" | "perai">("tts");
    /** 空 = 正常；"mic" = 麦克风打不开（引擎已降级打字模式）；"stt" = 没配识别接口 */
    const [micIssue, setMicIssue] = useState<"" | "mic" | "stt">("");
    const phaseRef = useRef<Phase>(phase);
    phaseRef.current = phase;

    const bridgeRef = useRef<IbCallBridgeHandle | null>(null);
    const openedRef = useRef(false);
    const disposedRef = useRef(false);
    const endedRef = useRef(false);
    /** 挂载代际号：严格模式「挂载→卸载→再挂载」时，旧实例的异步 open 不能落到新实例上 */
    const genRef = useRef(0);

    // 铃声：响铃 / 呼叫等待（CONNECTING）→ 接通（IDLE）→ 挂断（ENDED）
    const soundState = phase === "ringing" || phase === "opening" ? "CONNECTING" : phase === "ended" ? "ENDED" : "IDLE";
    useCallScreenSounds({ initiator, callState: soundState, session });

    // 来电等待接听：循环振动
    useEffect(() => {
        if (!isIncoming || phase !== "ringing") return;
        return startIncomingCallVibration();
    }, [isIncoming, phase]);

    // 通话是交互阻塞态：通话期间主动消息让路；挂断/卸载时 abort 当前通话 turn
    const callTurnRef = useRef<TurnHandle | null>(null);
    useEffect(() => {
        const turn = beginTurn({ kind: "call", characterId: character.id, sessionId: session.id });
        callTurnRef.current = turn;
        return () => {
            turn?.abort();
            turn?.end();
            callTurnRef.current = null;
        };
    }, [character.id, session.id]);

    // 通话期间暂停微信保活 / 离线推送兜底 / 定时追问
    useEffect(() => {
        suspendKeepAliveForCall();
        return () => { resumeKeepAliveAfterCall(); };
    }, []);
    useEffect(() => {
        void suspendBailoutsForCall(session.id);
        try { cancelFollowUp(session.id); } catch { /* ignore */ }
    }, [session.id]);

    const finish = useCallback(() => {
        if (endedRef.current) return;
        endedRef.current = true;
        setPhase("ended");
        onEnd();
    }, [onEnd]);

    // 挂载：装桥接 + 写「发起了语音通话」留痕 + 预加载引擎脚本
    useEffect(() => {
        const myGen = ++genRef.current;
        disposedRef.current = false;
        endedRef.current = false;
        openedRef.current = false;
        const handle = installIbCallBridge({ sessionId: session.id, characterId: character.id });
        bridgeRef.current = handle;

        // 通话留痕（与 float 自带通话屏同格式；严格模式重挂时不重复写）
        try {
            const msgs = loadChatMessages(session.id);
            const lastMsg = msgs[msgs.length - 1];
            if (!lastMsg || !(lastMsg.content || "").includes("发起了语音通话")) {
                const userName = resolveUserIdentity(character.id, "chat")?.name || "你";
                pushChatMessage({
                    sessionId: session.id,
                    role: isIncoming ? "assistant" : "user",
                    content: isIncoming ? `[我向${userName}发起了语音通话]` : `[我向${character.name}发起了语音通话]`,
                });
                notifyMessagesUpdated(session.id);
            }
        } catch {
            /* ignore */
        }

        // 旧版 float 通话的识别配置一次性迁移到 IB 的存储（必须在引擎 open→loadVT 之前）
        try { loadIbSttSettings(); } catch { /* ignore */ }
        void loadIbCallEngine().then(api => {
            if (genRef.current !== myGen) return;
            if (!api && !disposedRef.current) {
                toastGlobal("通话引擎加载失败，请刷新后重试", "error");
                finish();
            }
        });

        return () => {
            // 卸载（含严格模式的假卸载）：旧实例作废；真重挂时新 effect 会把 disposed 复位
            disposedRef.current = true;
            const api = getIbCallApi();
            try {
                if (api && api.active()) api.end("ui");
            } catch {
                /* ignore */
            }
            const h = bridgeRef.current;
            bridgeRef.current = null;
            if (h) {
                // 延迟卸载：让引擎 endCall 里的挂断留痕（dbPut）先落库
                window.setTimeout(() => { h.uninstall(); }, 1500);
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session.id, character.id]);

    // 接通：调用引擎 open()（用户拨号在挂载后自动进行；来电在接听时进行）
    const openEngine = useCallback(async () => {
        if (openedRef.current || disposedRef.current) return;
        openedRef.current = true;
        const myGen = genRef.current;
        const api = (getIbCallApi() || await loadIbCallEngine());
        if (genRef.current !== myGen || disposedRef.current) return; // 已卸载/已重挂：交给新实例
        if (!api) {
            toastGlobal("通话引擎加载失败，请刷新后重试", "error");
            finish();
            return;
        }
        if (api.active()) {
            setPhase("active");
            return;
        }
        try {
            await Promise.resolve(api.open());
        } catch (err) {
            console.warn("[ib-call] open failed", err);
        }
        if (genRef.current !== myGen || disposedRef.current) return;
        if (!api.active()) {
            // 引擎拒绝接通（没配 API Key / 通话已关闭 / 没有音频环境等，引擎自己已 toast 过）
            finish();
            return;
        }
        try {
            bridgeRef.current?.bridge.markStarted();
        } catch {
            /* ignore */
        }
        setPhase("active");
    }, [finish]);

    // 用户拨号：挂载后直接接通
    useEffect(() => {
        if (isIncoming) return;
        void openEngine();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 接通后轮询引擎状态：引擎内部挂断（挂断键 / 会话切换等）→ 收起通话层
    useEffect(() => {
        if (phase !== "active") return;
        const timer = window.setInterval(() => {
            const api = getIbCallApi();
            if (!api || !api.active()) {
                finish();
                return;
            }
            // 引擎会静默降级成打字模式：这里把原因变成一条看得见的提示，
            // 免得用户以为在收音、其实是麦克风被系统/WebView 挡住了。
            try {
                const st = api.micState ? api.micState() : null;
                if (!st || (!st.asrOff && st.hasStream)) setMicIssue("");
                else if (!st.sttReady) setMicIssue("stt");
                else setMicIssue("mic");
            } catch {
                /* ignore */
            }
        }, 350);
        return () => window.clearInterval(timer);
    }, [phase, finish]);

    // 引擎界面左上角齿轮 / 其它入口 → 打开设置面板
    useEffect(() => {
        const onOpen = () => setShowSettings(true);
        window.addEventListener(IB_CALL_OPEN_SETTINGS_EVENT, onOpen);
        return () => window.removeEventListener(IB_CALL_OPEN_SETTINGS_EVENT, onOpen);
    }, []);

    const handleAccept = useCallback(() => {
        setPhase("opening");
        void openEngine();
    }, [openEngine]);

    const handleReject = useCallback(() => {
        try {
            pushChatMessage({ sessionId: session.id, role: "user", content: "[我拒绝了语音通话]" });
            notifyMessagesUpdated(session.id);
        } catch {
            /* ignore */
        }
        endedRef.current = true;
        setPhase("ended");
        onEnd();
    }, [session.id, onEnd]);

    const avatar = character.avatar || "";
    const initial = (character.name || "?").charAt(0).toUpperCase();

    return (
        // 外壳不拦截点击：只有引擎界面/来电浮层/设置面板自己接收事件（缩成胶囊后手机仍可操作）
        <div className="absolute inset-0 z-[100]" style={{ pointerEvents: "none" }}>
            {/* 引擎宿主：IB 的 #ibcall / #ibcall-pill / #ibcall-toast 由引擎挂进这里 */}
            <div id="float-ibcall-host" />

            {/* 来电响铃（IB 引擎没有来电界面，由 float 补上） */}
            {phase === "ringing" && (
                <div
                    style={{
                        position: "absolute", inset: 0, zIndex: 130, pointerEvents: "auto", display: "flex", flexDirection: "column",
                        alignItems: "center", justifyContent: "space-between", padding: "64px 28px 56px",
                        color: "#fff",
                        background: "radial-gradient(120% 80% at 50% 0%, #3a5a8c 0%, #1d2f52 48%, #101a30 100%)",
                    }}
                >
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, marginTop: 36 }}>
                        <div style={{ fontSize: 15, opacity: 0.82, letterSpacing: 1 }}>语音来电</div>
                        <div
                            style={{
                                width: 116, height: 116, borderRadius: "50%", overflow: "hidden",
                                border: "2px solid rgba(255,255,255,0.55)", boxShadow: "0 14px 40px rgba(0,0,0,0.35)",
                                display: "flex", alignItems: "center", justifyContent: "center",
                                background: "rgba(255,255,255,0.14)", fontSize: 42, fontWeight: 600,
                            }}
                        >
                            {avatar ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                            ) : initial}
                        </div>
                        <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6 }}>{character.name}</div>
                        <div style={{ fontSize: 14, opacity: 0.75 }}>邀请你语音通话…</div>
                    </div>

                    <div style={{ display: "flex", gap: 72, alignItems: "center", justifyContent: "center", marginBottom: 12 }}>
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                            <button type="button" className="ui-call-btn ui-call-btn-danger" aria-label="拒绝" onClick={handleReject}>
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91" />
                                    <line x1="23" y1="1" x2="1" y2="23" />
                                </svg>
                            </button>
                            <span style={{ fontSize: 13, opacity: 0.8 }}>拒绝</span>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                            <button type="button" className="ui-call-btn ui-call-btn-success" aria-label="接听" onClick={handleAccept}>
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                                </svg>
                            </button>
                            <span style={{ fontSize: 13, opacity: 0.8 }}>接听</span>
                        </div>
                    </div>
                </div>
            )}

            {/* 拨号 / 接通中（引擎界面出来前的过渡） */}
            {phase === "opening" && (
                <div
                    style={{
                        position: "absolute", inset: 0, zIndex: 90, pointerEvents: "auto", display: "flex", flexDirection: "column",
                        alignItems: "center", justifyContent: "center", gap: 16, color: "#fff",
                        background: "radial-gradient(120% 80% at 50% 0%, #3a5a8c 0%, #1d2f52 48%, #101a30 100%)",
                    }}
                >
                    <div
                        style={{
                            width: 104, height: 104, borderRadius: "50%", overflow: "hidden",
                            border: "2px solid rgba(255,255,255,0.5)", display: "flex", alignItems: "center", justifyContent: "center",
                            background: "rgba(255,255,255,0.14)", fontSize: 38, fontWeight: 600,
                        }}
                    >
                        {avatar ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                        ) : initial}
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 600 }}>{character.name}</div>
                    <div style={{ fontSize: 14, opacity: 0.78 }}>正在接通…</div>
                </div>
            )}

            {/* 麦克风不可用 / 没配识别接口：引擎只闪一条 toast，这里给常驻提示与修复入口 */}
            {phase === "active" && micIssue && (
                <div
                    style={{
                        position: "absolute", left: 12, right: 12, top: 10, zIndex: 150, pointerEvents: "auto",
                        padding: "10px 12px", borderRadius: 12, color: "#fff", fontSize: 12, lineHeight: 1.6,
                        background: "rgba(24,38,66,0.92)", boxShadow: "0 10px 30px rgba(0,0,0,0.3)",
                        display: "flex", alignItems: "flex-start", gap: 10,
                    }}
                >
                    <div style={{ flex: 1 }}>
                        {micIssue === "mic" ? (
                            <>
                                <strong>麦克风没打开，现在是「打字模式」。</strong>
                                <div style={{ opacity: 0.85 }}>
                                    先到系统设置 → 应用 → 本 App → 权限，允许麦克风；若已允许仍不行，说明 WebView 记住了上次的拒绝，需要清除本 App 数据或重装 APK 后重新授权（清数据前先导出备份）。
                                </div>
                            </>
                        ) : (
                            <>
                                <strong>还没配语音识别接口，现在是「打字模式」。</strong>
                                <div style={{ opacity: 0.85 }}>点左上角齿轮 →「听写」，填好 Endpoint / API Key / 模型后重拨一通电话。</div>
                            </>
                        )}
                    </div>
                    <button
                        type="button"
                        className="ui-btn"
                        style={{ flexShrink: 0, padding: "4px 10px", fontSize: 12 }}
                        onClick={() => { setSettingsTab(micIssue === "mic" ? "call" : "stt"); setShowSettings(true); }}
                    >
                        去设置
                    </button>
                </div>
            )}

            {showSettings && (
                <IbCallSettingsPanel
                    characterId={character.id}
                    characterName={character.name}
                    initialTab={settingsTab}
                    onClose={() => setShowSettings(false)}
                />
            )}
        </div>
    );
}
