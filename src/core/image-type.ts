/** The pictures that models take. */
const MODEL_IMAGES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const

export type ImageMediaType = (typeof MODEL_IMAGES)[number]

export function isModelImage(mediaType: string | null): mediaType is ImageMediaType {
  return MODEL_IMAGES.some((known) => known === mediaType)
}

/** What a picture is by its first bytes, since its name may say something else. */
export function rasterMime(bytes: Uint8Array): string | null {
  const has = (signature: number[], offset = 0) => signature.every((value, index) => bytes[offset + index] === value)
  const ascii = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length))
  if (has([137, 80, 78, 71, 13, 10, 26, 10])) return 'image/png'
  if (has([255, 216, 255])) return 'image/jpeg'
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp'
  if (ascii(0, 2) === 'BM') return 'image/bmp'
  if (has([0, 0, 1, 0]) && bytes.length >= 6) return 'image/x-icon'
  if (ascii(4, 4) === 'ftyp' && ['avif', 'avis'].includes(ascii(8, 4))) return 'image/avif'
  return null
}
