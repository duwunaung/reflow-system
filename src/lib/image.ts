/** Downscale an image Blob to a small JPEG data URL (used for book covers). */
export async function downscaleImage(blob: Blob, maxWidth = 360): Promise<string | undefined> {
  try {
    const bitmap = await createImageBitmap(blob)
    const scale = Math.min(1, maxWidth / Math.max(1, bitmap.width))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) {
      bitmap.close?.()
      return undefined
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close?.()
    return canvas.toDataURL('image/jpeg', 0.82)
  } catch {
    return undefined
  }
}
