"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { User } from "lucide-react";

import { resolveAvatarImgSrc } from "@/lib/chat-avatar-cache";

/**
 * 聊天里「我的头像」统一渲染：
 * - dataURL 转成共享 blob URL，避免每条消息重复携带几百 KB 的 base64；
 * - 图片解码失败 / 地址失效时显示默认小人，而不是留一个空白方块。
 */
export function ChatUserAvatar({
    src,
    className = "",
    imgClassName = "w-full h-full object-cover",
    iconSize = 20,
    alt = "Me",
    ariaHidden,
    fallback,
}: {
    src?: string | null;
    className?: string;
    imgClassName?: string;
    iconSize?: number;
    alt?: string;
    ariaHidden?: boolean;
    fallback?: ReactNode;
}) {
    const [failed, setFailed] = useState(false);
    // 换头像后重新尝试新地址；URL 不变时不重复重置
    useEffect(() => { setFailed(false); }, [src]);
    const url = useMemo(() => resolveAvatarImgSrc(src), [src]);

    return (
        <div className={className} aria-hidden={ariaHidden}>
            {url && !failed ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={url}
                    alt={alt}
                    className={imgClassName}
                    draggable={false}
                    onError={() => setFailed(true)}
                />
            ) : (
                fallback ?? <User size={iconSize} color="var(--c-text)" />
            )}
        </div>
    );
}
