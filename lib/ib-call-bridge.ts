// lib/ib-call-bridge.ts
//
// IB 通话引擎 ↔ float 的桥接层。
//
// 引擎（public/ib-call/ib-call-engine.js，移植自 IB机）是独立脚本，不认识 float 的角色、
// 会话与聊天生成。这里把它的全局钩子（window.__floatIbCallBridge）接到 float：
//   · getActiveCfg / getCfgs / getUserName —— 角色 → IB 的 cfg（id/name/avatar/apiKey）
//   · sendQuickText —— 通话一轮：用户话落库（带声学语气 callTone）→ generateChatCompletion
//                      （流式增量回灌引擎做逐句朗读）→ 回复解析落库（origin: "call"）
//   · callAI —— 通话心跳（TA 主动开口）的非流式生成
//   · dbPut / dbGetByIndex / dbGetAll —— 引擎写结束留痕、读最近对话
//   · onOpenSettings —— 通话页齿轮 / 设置入口
//
// 提示词：每轮用 ephemeralSystemNote 注入 IB 的【语音通话】说明 + 外语模式 + 【语气·通话】；
// 历史里带 callTone 的用户消息只在「发给 API 的副本」里改写成
// 「[语音通话｜声学语气参考: …] 原文」（与 IB 一致，气泡与库里原文不带）。

import { loadCharacters } from "@/lib/character-storage";
import {
    createResponseBatchId,
    findChatSessionById,
    getLatestCharacterStateValues,
    loadChatMessages,
    pushChatMessage,
    type ChatMessage,
    type ChatSession,
} from "@/lib/chat-storage";
import { flattenCompletionResult, generateChatCompletion } from "@/lib/chat-engine";
import { parseAIResponse } from "@/lib/rich-message-parser";
import {
    loadApiConfigs,
    loadBindingConfig,
    resolveBinding,
    resolveUserIdentity,
} from "@/lib/settings-storage";
import {
    getIbCallApi,
    IB_CALL_OPEN_SETTINGS_EVENT,
    IB_TONE_CALL_CLAUSE,
    IB_TONE_CALL_EL_CLAUSE,
    isIbCallToneOn,
    stripIbSpeechMarks,
    type IbCallCfg,
    type IbCallEngineApi,
    type IbCallSettings,
} from "@/lib/ib-call-engine";

export type IbCallQuickTextOpts = {
    callTone?: string;
    images?: unknown[];
    ephImages?: unknown[];
} | null;

export type IbCallBridge = {
    getActiveCfg(): IbCallCfg | null;
    getCfgs(): IbCallCfg[];
    getUserName(): string;
    sendQuickText(text: string, opts?: IbCallQuickTextOpts): Promise<boolean>;
    callAI(args: { cfgId?: string; ctx: string; systemPrompt?: string; signal?: AbortSignal }): Promise<{ t: string }>;
    dbPut(tbl: string, obj: Record<string, unknown>): Promise<unknown>;
    dbGetAll(tbl: string): Promise<unknown[]>;
    dbGetByIndex(tbl: string, idx: string, key: string): Promise<unknown[]>;
    dbGet(tbl: string, id: string): Promise<unknown>;
    onOpenSettings(): void;
    onEngineEnd(cfgId?: string): void;
    /** 引擎真正接通（open 成功）时调用：把通话计时起点对齐到这一刻（来电等待不计入时长） */
    markStarted(): void;
};

type BridgeState = {
    sessionId: string;
    characterId: string;
    userName: string;
    startedAt: number;
    turnCount: number;
    endWritten: boolean;
};

const bridgeGlobal = () => window as unknown as { __floatIbCallBridge?: IbCallBridge };

let currentState: BridgeState | null = null;

function fmtCallDuration(sec: number): string {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function dispatchMessagesUpdated(sessionId: string): void {
    try {
        window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
    } catch {
        /* ignore */
    }
}

function hasApiConfig(characterId: string): boolean {
    try {
        const binding = resolveBinding(loadBindingConfig(), characterId, "chat");
        const api = loadApiConfigs().find(c => c.id === binding.apiConfigId);
        return !!(api && String(api.apiKey || "").trim());
    } catch {
        return true;
    }
}

function buildCfg(characterId: string, sessionId: string): IbCallCfg | null {
    const character = loadCharacters().find(c => c.id === characterId);
    const session = findChatSessionById(sessionId);
    if (!character && !session) return null;
    const name = session?.alias || character?.name || "TA";
    return {
        id: characterId,
        name,
        avatar: (character?.avatar || "") as string,
        apiKey: hasApiConfig(characterId),
        vision: true,
    };
}

/** 库里带 callTone 的通话轮 → 发给 API 的副本改写成「[语音通话｜声学语气参考: …] 原文」（IB 原样规则） */
function buildApiHistory(sessionId: string, api: IbCallEngineApi, toneOn: boolean): ChatMessage[] {
    const list = loadChatMessages(sessionId);
    if (!toneOn) return list;
    let changed = false;
    const out = list.map(m => {
        if (m.role !== "user" || !m.callTone) return m;
        const c = m.content || "";
        if (!(c.startsWith("[语音通话] ") || c.startsWith("[视频通话] "))) return m;
        const tn = api.toneNatural(m.callTone);
        if (!tn) return m;
        changed = true;
        // "[语音通话" + "｜声学语气参考: …" + "] " + 原文（跳过 7 字符的前缀）
        return { ...m, content: `${c.slice(0, 5)}｜声学语气参考: ${tn}] ${c.slice(7)}` };
    });
    return changed ? out : list;
}

function isElevenV3OrV4(eff: IbCallSettings & Record<string, unknown>): boolean {
    if (eff.tts !== "cloud" || eff.provider !== "el") return false;
    const model = String(eff.model || "eleven_multilingual_v2").toLowerCase();
    return /eleven_v4|(^|[^a-z0-9])v4([^0-9]|$)/.test(model) || /v3/.test(model);
}

/** 通话回合的一次性系统提示：IB 的【语音通话】说明 + 外语模式 + 语气标记要求 */
function buildCallSystemNote(api: IbCallEngineApi, eff: IbCallSettings & Record<string, unknown>, toneOn: boolean): string {
    let note = api.callInstrBlock();
    note += "\n本次是实时语音通话：你的回复会被逐句朗读给对方，只输出你要说出口的话；除语气标记【语气：X】外，不要输出状态栏、内心独白、气泡、表情包、引用、代码块或其它任何方括号/尖括号格式标记。尤其不要输出「[我向…发起了语音通话]」「[我向…发起了视频通话]」「[语音条…]」这类标记——那会被界面当成发起新通话或发送语音条，打断当前通话。";
    const lang = String(eff.lang || "");
    if (lang && (lang === "en" || lang === "ja" || lang === "ko")) {
        try {
            note += api.callLangClause(lang);
        } catch {
            /* ignore */
        }
    }
    if (toneOn) {
        note += IB_TONE_CALL_CLAUSE;
        if (isElevenV3OrV4(eff)) note += IB_TONE_CALL_EL_CLAUSE;
    }
    return note;
}

const NON_CHAT_MEDIA = new Set([
    "voice_call", "video_call", "poke",
    "accept_red_packet", "decline_red_packet", "accept_transfer", "decline_transfer",
    "accept_payment_request", "decline_payment_request",
]);

/** 把 AI 回复按 float 的富消息规则解析并落库（origin: "call"，与 float 自带通话一致） */
function persistAssistantReply(session: ChatSession, fullText: string): string[] {
    const previousState = getLatestCharacterStateValues(session.contactId);
    const { parts, stateValues, freshStateValues, statusPanel, innerMonologue } = parseAIResponse(fullText, previousState);
    const chatParts = parts.filter(p => !p.mediaType || !NON_CHAT_MEDIA.has(p.mediaType));
    const batchId = createResponseBatchId();
    const created: string[] = [];
    let firstPushed = false;
    const pushOne = (msg: Parameters<typeof pushChatMessage>[0]) => {
        const saved = pushChatMessage({ ...msg, responseBatchId: batchId, rawResponseText: firstPushed ? undefined : fullText });
        firstPushed = true;
        created.push(saved.id);
    };

    if (chatParts.length === 0 && (statusPanel || innerMonologue)) {
        pushOne({
            sessionId: session.id,
            role: "assistant",
            content: "",
            statusPanel,
            innerMonologue,
            stateValues: stateValues.length > 0 ? stateValues : undefined,
            freshStateValues,
            origin: "call",
        });
    } else {
        chatParts.forEach((part, idx) => {
            const content = part.mediaType ? String(part.content || "") : stripIbSpeechMarks(String(part.content || "")).trim();
            if (!part.mediaType && !content) return;
            const first = idx === 0;
            pushOne({
                sessionId: session.id,
                role: "assistant",
                content,
                mediaType: part.mediaType,
                mediaData: part.mediaData,
                origin: "call",
                statusPanel: first && statusPanel ? statusPanel : undefined,
                innerMonologue: first && innerMonologue ? innerMonologue : undefined,
                stateValues: first && stateValues.length > 0 ? stateValues : undefined,
                freshStateValues: first ? freshStateValues : undefined,
            });
        });
    }
    return created;
}

type GenOutcome = { text: string; spoken: string; streamed: boolean };

/** 通话生成：优先流式（增量回灌引擎逐句朗读）；渠道不支持流式时退回整段请求 */
async function generateForCall(
    session: ChatSession,
    history: ChatMessage[],
    note: string,
    signal: AbortSignal,
    onAcc: (acc: string) => void,
): Promise<GenOutcome> {
    let acc = "";
    let streamed = false;
    try {
        const streamSession: ChatSession = session.streamOnline === true ? session : { ...session, streamOnline: true };
        const res = await generateChatCompletion(streamSession, history, {
            appTags: ["chat", "voice"],
            ephemeralSystemNote: note,
            signal,
        }, {
            onStreamDelta: (delta: string) => {
                if (!delta) return;
                streamed = true;
                acc += delta;
                try {
                    onAcc(acc);
                } catch {
                    /* 引擎回调异常不影响生成 */
                }
            },
        });
        const text = flattenCompletionResult(res) || acc;
        return { text, spoken: streamed ? acc : text, streamed };
    } catch (err) {
        if (signal.aborted) throw err;
        if (!streamed && acc === "") {
            // 部分渠道不支持 SSE：退回非流式整段请求
            const res = await generateChatCompletion(session, history, {
                appTags: ["chat", "voice"],
                ephemeralSystemNote: note,
                signal,
            }, {});
            const text = flattenCompletionResult(res);
            return { text, spoken: text, streamed: false };
        }
        throw err;
    }
}

function toIbMessage(m: ChatMessage, fid: string): Record<string, unknown> {
    return {
        id: m.id,
        role: m.role,
        content: m.content,
        friendId: fid,
        threadId: "",
        timestamp: Date.parse(m.createdAt) || 0,
        senderName: m.senderName,
    };
}

function createBridge(state: BridgeState): IbCallBridge {
    const { sessionId, characterId } = state;

    const bridge: IbCallBridge = {
        getActiveCfg() {
            if (currentState !== state) return null;
            return buildCfg(characterId, sessionId);
        },
        getCfgs() {
            if (currentState !== state) return [];
            const cfg = buildCfg(characterId, sessionId);
            return cfg ? [cfg] : [];
        },
        getUserName() {
            try {
                const ui = resolveUserIdentity(characterId, "chat");
                return ui?.name || state.userName || "你";
            } catch {
                return state.userName || "你";
            }
        },

        async sendQuickText(text: string, opts?: IbCallQuickTextOpts): Promise<boolean> {
            const api = getIbCallApi();
            if (!api || currentState !== state) return false;
            const key = `${characterId}|`;
            if (api.isSending(key)) {
                api.toast("上一条还在回，稍等");
                return false;
            }
            const session = findChatSessionById(sessionId);
            if (!session) {
                api.toast("会话不存在");
                return false;
            }
            const content = String(text || "");
            if (!content) return false;

            const ac = new AbortController();
            api.trackSend(key, ac);
            state.turnCount += 1;
            state.endWritten = false;

            try {
                // 1. 用户这轮落库（保留「[语音通话] 」前缀，带声学语气 callTone）
                const userMsg = pushChatMessage({
                    sessionId,
                    role: "user",
                    content,
                    origin: "call",
                    callTone: opts && opts.callTone ? String(opts.callTone).slice(0, 240) : undefined,
                });
                dispatchMessagesUpdated(sessionId);

                // 2. 本轮有效声音设置 + 系统提示
                let eff: IbCallSettings & Record<string, unknown>;
                try {
                    eff = api.callEffMerge(await api.loadCALL(true), characterId);
                } catch {
                    eff = api.callEffMerge({} as IbCallSettings, characterId);
                }
                const toneOn = isIbCallToneOn(eff, characterId);
                const history = buildApiHistory(sessionId, api, toneOn);
                const note = buildCallSystemNote(api, eff, toneOn);

                // 3. 生成（流式增量 → 引擎逐句朗读；打断时 abort）
                const cfg = buildCfg(characterId, sessionId);
                const outcome = await generateForCall(session, history, note, ac.signal, (acc) => {
                    if (cfg) api._onDelta(cfg, acc, null);
                });

                if (ac.signal.aborted || currentState !== state) {
                    try {
                        if (cfg) api._onTurnEnd(cfg);
                    } catch {
                        /* ignore */
                    }
                    return true;
                }

                // 4. 回复解析落库 + 把收尾交给引擎（补读流式尾巴 / 整段朗读）
                if (outcome.text.trim()) {
                    try {
                        persistAssistantReply(session, outcome.text);
                        dispatchMessagesUpdated(sessionId);
                    } catch (err) {
                        console.warn("[ib-call] persist assistant reply failed", err);
                    }
                }
                if (cfg) {
                    try {
                        api._onAiMsg(cfg, { id: `call_ai_${userMsg.id}`, content: outcome.spoken || outcome.text }, null);
                    } catch {
                        /* ignore */
                    }
                    try {
                        api._onTurnEnd(cfg);
                    } catch {
                        /* ignore */
                    }
                }
                return true;
            } catch (err) {
                const aborted = ac.signal.aborted || (err instanceof Error && err.name === "AbortError");
                const cfg = buildCfg(characterId, sessionId);
                if (cfg) {
                    try {
                        api._onTurnEnd(cfg);
                    } catch {
                        /* ignore */
                    }
                }
                if (!aborted) {
                    const msg = err instanceof Error ? err.message : String(err);
                    try {
                        api.toast(`发送失败：${msg.slice(0, 80)}`);
                    } catch {
                        /* ignore */
                    }
                }
                return true;
            } finally {
                try {
                    api.untrackSend(key);
                } catch {
                    /* ignore */
                }
            }
        },

        async callAI(args): Promise<{ t: string }> {
            const api = getIbCallApi();
            if (!api || currentState !== state) return { t: "" };
            const session = findChatSessionById(sessionId);
            if (!session) return { t: "" };
            let eff: IbCallSettings & Record<string, unknown>;
            try {
                eff = api.callEffMerge(await api.loadCALL(true), characterId);
            } catch {
                eff = api.callEffMerge({} as IbCallSettings, characterId);
            }
            const toneOn = isIbCallToneOn(eff, characterId);
            const history = buildApiHistory(sessionId, api, toneOn);
            const ctxMsg: ChatMessage = {
                id: `call_hb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                sessionId,
                role: "user",
                content: String(args.ctx || ""),
                status: "sent",
                createdAt: new Date().toISOString(),
            };
            const note = buildCallSystemNote(api, eff, toneOn);
            const res = await generateChatCompletion(session, [...history, ctxMsg], {
                appTags: ["chat", "voice"],
                ephemeralSystemNote: note,
                signal: args.signal,
            }, {});
            return { t: flattenCompletionResult(res) };
        },

        async dbPut(tbl, obj) {
            if (tbl !== "chatMessages" || !obj || currentState !== state) return obj;
            const o = obj as Record<string, unknown>;
            // ① 通话结束留痕 → float 的挂断系统消息格式（聊天室折叠 / 通话统计都认它）
            if (o.callEnd && typeof o.callEnd === "object") {
                const dur = Number((o.callEnd as { dur?: number }).dur) || Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));
                if (!state.endWritten) {
                    state.endWritten = true;
                    pushChatMessage({
                        sessionId,
                        role: "user",
                        content: "[我挂断了语音通话]",
                        mediaData: { callDuration: fmtCallDuration(dur) },
                    });
                    dispatchMessagesUpdated(sessionId);
                }
                return obj;
            }
            // ② 心跳主动开口（callHb）
            if (o.callHb) {
                const content = stripIbSpeechMarks(String(o.content || "")).trim();
                if (content) {
                    pushChatMessage({
                        sessionId,
                        role: "assistant",
                        content,
                        origin: "call",
                        responseBatchId: createResponseBatchId(),
                    });
                    dispatchMessagesUpdated(sessionId);
                }
                return obj;
            }
            // ③ 其它（如语音条留档回写）——按通话消息落库
            const role = o.role === "assistant" ? "assistant" : "user";
            const content = stripIbSpeechMarks(String(o.content || "")).trim();
            if (content) {
                pushChatMessage({ sessionId, role, content, origin: "call" });
                dispatchMessagesUpdated(sessionId);
            }
            return obj;
        },

        async dbGetAll(tbl) {
            if (tbl !== "chatMessages" || currentState !== state) return [];
            return loadChatMessages(sessionId).map(m => toIbMessage(m, characterId));
        },

        async dbGetByIndex(tbl) {
            if (tbl !== "chatMessages" || currentState !== state) return [];
            return loadChatMessages(sessionId).map(m => toIbMessage(m, characterId));
        },

        async dbGet() {
            return null;
        },

        onOpenSettings() {
            try {
                window.dispatchEvent(new CustomEvent(IB_CALL_OPEN_SETTINGS_EVENT));
            } catch {
                /* ignore */
            }
        },

        onEngineEnd() {
            if (currentState !== state) return;
            if (!state.endWritten) {
                const dur = Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));
                state.endWritten = true;
                try {
                    pushChatMessage({
                        sessionId,
                        role: "user",
                        content: "[我挂断了语音通话]",
                        mediaData: { callDuration: fmtCallDuration(dur) },
                    });
                    dispatchMessagesUpdated(sessionId);
                } catch {
                    /* ignore */
                }
            }
        },

        markStarted() {
            if (currentState === state) state.startedAt = Date.now();
        },
    };
    return bridge;
}

export type IbCallBridgeHandle = {
    bridge: IbCallBridge;
    uninstall(): void;
};

/** 安装桥接（一通电话一个实例）。重复安装会替换旧的；旧句柄 uninstall 不会误删新实例 */
export function installIbCallBridge(input: { sessionId: string; characterId: string }): IbCallBridgeHandle {
    let userName = "你";
    try {
        userName = resolveUserIdentity(input.characterId, "chat")?.name || "你";
    } catch {
        userName = "你";
    }
    const state: BridgeState = {
        sessionId: input.sessionId,
        characterId: input.characterId,
        userName,
        startedAt: Date.now(),
        turnCount: 0,
        endWritten: false,
    };
    currentState = state;
    const bridge = createBridge(state);
    try {
        bridgeGlobal().__floatIbCallBridge = bridge;
    } catch {
        /* ignore */
    }
    return {
        bridge,
        uninstall() {
            if (currentState === state) {
                currentState = null;
                try {
                    if (bridgeGlobal().__floatIbCallBridge === bridge) delete bridgeGlobal().__floatIbCallBridge;
                } catch {
                    /* ignore */
                }
            }
        },
    };
}

export function getIbCallBridge(): IbCallBridge | null {
    try {
        return bridgeGlobal().__floatIbCallBridge || null;
    } catch {
        return null;
    }
}
