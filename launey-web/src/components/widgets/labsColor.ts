import { normalizeHexColor } from '../../lib/iconCustomization'

export type LauneyLabsColorFormat = 'hex' | 'rgb' | 'hsb'

export function hexToPalettePoint(hex: string) {
  const rgb = hexToRgb(hex)

  if (!rgb) {
    return { x: 0.5, y: 0.5 }
  }

  // Find the closest point on the displayed spectrum, including neutral colours.
  let best = { x: 0, y: 0 }
  let distance = Infinity
  for (let xi = 0; xi <= 200; xi++) {
    for (let yi = 0; yi <= 100; yi++) {
      const sample = palettePointToRgb(xi / 200, yi / 100)
      const error = (sample.r - rgb.r) ** 2 + (sample.g - rgb.g) ** 2 + (sample.b - rgb.b) ** 2
      if (error < distance) { distance = error; best = { x: xi / 200, y: yi / 100 } }
    }
  }
  return best
}

export function palettePointToHex(x: number, y: number) {
  return rgbToHex(palettePointToRgb(x, y))
}

function palettePointToRgb(x: number, y: number) {
  const base = getPaletteBaseRgb(clamp(x, 0, 1))
  const position = y <= 0.04 ? 0 : y >= 0.96 ? 1 : clamp((y - 0.04) / 0.92, 0, 1)
  const blend = position <= 0.5 ? position * 2 : (1 - position) * 2
  const target = position <= 0.5 ? 255 : 0
  return {
    r: Math.round(target * (1 - blend) + base.r * blend),
    g: Math.round(target * (1 - blend) + base.g * blend),
    b: Math.round(target * (1 - blend) + base.b * blend),
  }
}

function getPaletteBaseRgb(x: number) {
  const stops = [
    { position: 0, color: { r: 255, g: 0, b: 61 } },
    { position: 0.14, color: { r: 255, g: 0, b: 212 } },
    { position: 0.28, color: { r: 75, g: 0, b: 255 } },
    { position: 0.42, color: { r: 0, g: 200, b: 255 } },
    { position: 0.56, color: { r: 0, g: 255, b: 130 } },
    { position: 0.72, color: { r: 216, g: 255, b: 0 } },
    { position: 0.86, color: { r: 255, g: 159, b: 0 } },
    { position: 1, color: { r: 255, g: 31, b: 0 } },
  ]
  const nextStopIndex = stops.findIndex((stop) => x <= stop.position)

  if (nextStopIndex <= 0) {
    return stops[0].color
  }

  const previousStop = stops[nextStopIndex - 1]
  const nextStop = stops[nextStopIndex]
  const progress = (x - previousStop.position) / (nextStop.position - previousStop.position)

  return {
    r: lerpChannel(previousStop.color.r, nextStop.color.r, progress),
    g: lerpChannel(previousStop.color.g, nextStop.color.g, progress),
    b: lerpChannel(previousStop.color.b, nextStop.color.b, progress),
  }
}

function lerpChannel(from: number, to: number, progress: number) {
  return Math.round(from + (to - from) * progress)
}

export function parseColorValue(value: string, format: LauneyLabsColorFormat) {
  if (format === 'hex') {
    return normalizeHexColor(value)
  }

  const channels = value.match(/\d+(?:\.\d+)?/g)?.map(Number)

  if (!channels || channels.length < 3) {
    return null
  }

  if (format === 'rgb') {
    return rgbToHex({
      r: clamp(Math.round(channels[0]), 0, 255),
      g: clamp(Math.round(channels[1]), 0, 255),
      b: clamp(Math.round(channels[2]), 0, 255),
    })
  }

  return hsbToHex(channels[0], channels[1], channels[2])
}

export function formatColorValue(hex: string, format: LauneyLabsColorFormat) {
  const rgb = hexToRgb(hex)

  if (!rgb) {
    return hex
  }

  if (format === 'hex') {
    return hex.replace('#', '')
  }

  if (format === 'rgb') {
    return `${rgb.r}, ${rgb.g}, ${rgb.b}`
  }

  const hsb = rgbToHsb(rgb.r, rgb.g, rgb.b)
  return `${Math.round(hsb.h)}, ${Math.round(hsb.s)}%, ${Math.round(hsb.b)}%`
}

function hexToRgb(hex: string) {
  const normalized = normalizeHexColor(hex)

  if (!normalized) {
    return null
  }

  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
  }
}

function rgbToHex(rgb: { r: number; g: number; b: number }) {
  return `#${[rgb.r, rgb.g, rgb.b]
    .map((channel) => Math.round(clamp(channel, 0, 255)).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`
}

function rgbToHsb(r: number, g: number, b: number) {
  const red = r / 255
  const green = g / 255
  const blue = b / 255
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const delta = max - min
  const hue =
    delta === 0
      ? 0
      : max === red
        ? 60 * (((green - blue) / delta) % 6)
        : max === green
          ? 60 * ((blue - red) / delta + 2)
          : 60 * ((red - green) / delta + 4)

  return {
    h: hue < 0 ? hue + 360 : hue,
    s: max === 0 ? 0 : (delta / max) * 100,
    b: max * 100,
  }
}

function hsbToHex(hue: number, saturation: number, brightness: number) {
  const normalizedHue = ((hue % 360) + 360) % 360
  const normalizedSaturation = clamp(saturation, 0, 100) / 100
  const normalizedBrightness = clamp(brightness, 0, 100) / 100
  const chroma = normalizedBrightness * normalizedSaturation
  const x = chroma * (1 - Math.abs(((normalizedHue / 60) % 2) - 1))
  const match = normalizedBrightness - chroma
  const [red, green, blue] =
    normalizedHue < 60
      ? [chroma, x, 0]
      : normalizedHue < 120
        ? [x, chroma, 0]
        : normalizedHue < 180
          ? [0, chroma, x]
          : normalizedHue < 240
            ? [0, x, chroma]
            : normalizedHue < 300
              ? [x, 0, chroma]
              : [chroma, 0, x]

  return rgbToHex({
    r: (red + match) * 255,
    g: (green + match) * 255,
    b: (blue + match) * 255,
  })
}

function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, value)) }
