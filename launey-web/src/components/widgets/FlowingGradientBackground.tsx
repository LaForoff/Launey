import type { CSSProperties } from 'react'
import './FlowingGradientBackground.css'

interface FlowingGradientBackgroundProps {
  colors?: readonly string[]
  isAnimated?: boolean
}

type FlowBlobStyle = CSSProperties & {
  '--flow-color': string
}

export const LAUNEY_FLOW_COLORS = [
  '#dce8ff',
  '#4f8edc',
  '#2456a4',
  '#777b96',
  '#c27a36',
  '#b8c5df',
] as const

export function FlowingGradientBackground({
  colors = LAUNEY_FLOW_COLORS,
  isAnimated = true,
}: FlowingGradientBackgroundProps) {
  return (
    <div className={isAnimated ? 'flowing-gradient-background' : 'flowing-gradient-background is-paused'} aria-hidden="true">
      {colors.map((color, index) => (
        <span
          key={`${color}-${index}`}
          className={`flowing-gradient-fade-layer flowing-gradient-fade-layer-${(index % 6) + 1}`}
        >
          <span
            className={`flowing-gradient-blob-shell flowing-gradient-blob-shell-${(index % 6) + 1}`}
          >
            <span
              className={`flowing-gradient-blob flowing-gradient-blob-${(index % 6) + 1}`}
              style={{ '--flow-color': color } as FlowBlobStyle}
            />
          </span>
        </span>
      ))}
    </div>
  )
}
