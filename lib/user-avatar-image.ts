/** 将相册图片压缩为适合本地用户头像保存的 data URL。
 *  聊天里同一个头像会在每条消息上重复渲染，192px 足够 40px 圆图在高清屏显示，
 *  又把单张 dataURL 从几百 KB 压到十几 KB，低内存 WebView 不会再丢解码。 */
export function fileToUserAvatarDataUrl(file: File, maxSize = 192, quality = 0.82): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("无法读取图片"));
        reader.onload = () => {
            const image = new Image();
            image.onerror = () => reject(new Error("无法处理图片"));
            image.onload = () => {
                const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
                const canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(image.width * scale));
                canvas.height = Math.max(1, Math.round(image.height * scale));
                const context = canvas.getContext("2d");
                if (!context) { reject(new Error("无法处理图片")); return; }
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL("image/webp", quality));
            };
            image.src = String(reader.result || "");
        };
        reader.readAsDataURL(file);
    });
}
