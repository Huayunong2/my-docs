export const spaceIconFileTypes = "image/svg+xml,image/png,image/jpeg,image/webp";

export async function readSpaceIcon(file: File) {
  if (!spaceIconFileTypes.split(",").includes(file.type) || file.size > 256 * 1024) {
    throw new Error("请选择不超过 256 KB 的 SVG、PNG、JPEG 或 WebP 图片。");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || Math.max(width, height) > 4096) throw new Error();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const context = canvas.getContext("2d");
    if (!context) throw new Error();
    const scale = 32 / Math.max(width, height);
    const targetWidth = width * scale;
    const targetHeight = height * scale;
    context.drawImage(image, (32 - targetWidth) / 2, (32 - targetHeight) / 2, targetWidth, targetHeight);
    const png = canvas.toDataURL("image/png").split(",")[1];
    if (!png || png.length > 6000) throw new Error();
    return `png:${png}`;
  } catch {
    throw new Error("无法读取这张图片，请选择有效且边长不超过 4096 像素的图标。");
  } finally {
    URL.revokeObjectURL(url);
  }
}
