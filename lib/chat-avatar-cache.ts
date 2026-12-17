// 聊天头像显示缓存：把 dataURL 头像换成一个共享的 blob URL。
//
// 聊天流里同一个头像会被每条消息重复渲染一次 <img>。若直接用 640px 的
// base64 dataURL 做 src，DOM 里会塞进几十份几百 KB 的长字符串，低内存
// WebView 容易丢弃图片解码、滚动时头像忽隐忽现。转成 blob URL 后：
//   - 同一头像只解析一次，所有 <img> 共用同一个短 URL 与同一份解码缓存；
//   - DOM 属性从几百 KB 变成几十字节。
// 生成失败时静默回退到原 src，不改变任何存储格式。

const MAX_CACHED = 32;
const blobUrlBySource = new Map<string, string>();

export function resolveAvatarImgSrc(source: string | null | undefined): string {
    const src = typeof source === "string" ? source : "";
    if (!src.startsWith("data:")) return src;
    if (typeof window === "undefined" || typeof window.atob !== "function" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return src;

    const hit = blobUrlBySource.get(src);
    if (hit) return hit;

    try {
        const comma = src.indexOf(",");
        if (comma < 0 || !/;base64/i.test(src.slice(0, comma))) return src;
        const mime = src.slice(5, comma).split(";")[0] || "image/png";
        const binary = window.atob(src.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
        blobUrlBySource.set(src, url);
        if (blobUrlBySource.size > MAX_CACHED) {
            const oldest = blobUrlBySource.keys().next().value;
            if (oldest !== undefined && oldest !== src) {
                const staleUrl = blobUrlBySource.get(oldest) || "";
                blobUrlBySource.delete(oldest);
                try { if (staleUrl) URL.revokeObjectURL(staleUrl); } catch { /* ignore */ }
            }
        }
        return url;
    } catch {
        return src;
    }
}
