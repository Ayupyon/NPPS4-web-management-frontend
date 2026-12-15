export const cardWidth = 512
export const cardHeight = 720
export const minZoom = 100
export const maxZoom = 500
export interface Crop {
  mode: 'crop'
  zoom: number
  x: number
  y: number
  rendered?: string
}
export type Frame = { mode: 'fixed' } | Crop
export function centered(): Crop {
  return { mode: 'crop', zoom: minZoom, x: 0.5, y: 0.5 }
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))

// Positions are fractions of the excess image on each axis. Using the same
// point for object-position and transform-origin gives this crop at any size.
export function sourceRect(w: number, h: number, crop: Crop) {
  const scale = Math.max(cardWidth / w, cardHeight / h) * crop.zoom / 100
  const width = Math.min(w, cardWidth / scale)
  const height = Math.min(h, cardHeight / scale)
  return { x: (w - width) * crop.x, y: (h - height) * crop.y, width, height }
}

export function pan(crop: Crop, w: number, h: number, dx: number, dy: number): Crop {
  const rect = sourceRect(w, h, crop)
  // dx and dy are fractions of the displayed card dimensions.
  const move = (pos: number, delta: number, excess: number) =>
    excess > 1e-8 ? clamp(pos - delta / excess) : pos
  return { mode: 'crop', zoom: crop.zoom,
    x: move(crop.x, dx, w / rect.width - 1), y: move(crop.y, dy, h / rect.height - 1) }
}

export async function renderCrop(src: string, crop: Crop): Promise<string> {
  const image = new Image()
  image.src = src
  await image.decode()
  const { x, y, width, height } = sourceRect(image.naturalWidth, image.naturalHeight, crop)
  const canvas = document.createElement('canvas')
  canvas.width = cardWidth
  canvas.height = cardHeight
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, x, y, width, height, 0, 0, cardWidth, cardHeight)
  return canvas.toDataURL('image/png').split(',')[1]
}
