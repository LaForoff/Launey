import { type CSSProperties, useId } from 'react'
import type { IconCustomization } from '../../types/space'
import { isBlobIconPath, isLocalUserIconPath } from '../../lib/iconApi'
import { normalizeIconCustomization } from '../../lib/iconCustomization'
import { StableIconImage } from './StableIconImage'
import './CustomizableIcon.css'

interface CustomizableIconProps {
  src: string
  customization?: IconCustomization
  className?: string
  imageClassName?: string
  contentFit?: 'contain' | 'cover'
  alt?: string
  loading?: 'eager' | 'lazy'
  decoding?: 'sync' | 'async' | 'auto'
  fetchPriority?: 'high' | 'low' | 'auto'
  onLoad?: () => void
  onError?: () => void
}

export function CustomizableIcon({
  src,
  customization,
  className,
  imageClassName,
  contentFit,
  alt = '',
  loading,
  decoding,
  fetchPriority,
  onLoad,
  onError,
}: CustomizableIconProps) {
  const maskClipId = useId()
  const normalized = customization ? normalizeIconCustomization(customization) : null

  return (
    <span
      className={[
        'customizable-icon',
        normalized?.hasBackground ? 'has-custom-background' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        {
          '--icon-custom-scale': normalized ? normalized.scale / 100 : 1,
          '--icon-custom-background': normalized?.backgroundColor,
          '--icon-mask-clip': `url(#${maskClipId})`,
        } as CSSProperties
      }
    >
      <svg className="customizable-icon-definitions" aria-hidden="true">
        <defs>
          <clipPath id={maskClipId} clipPathUnits="objectBoundingBox">
            <path d="M .5 0 C .96 0 1 .04 1 .5 C 1 .96 .96 1 .5 1 C .04 1 0 .96 0 .5 C 0 .04 .04 0 .5 0 Z" />
          </clipPath>
        </defs>
      </svg>
      <span className="customizable-icon-surface">
        <span className="customizable-icon-image-mask">
          <StableIconImage
            className={['customizable-icon-image', imageClassName ?? ''].filter(Boolean).join(' ')}
            style={{ objectFit: contentFit ?? (isBlobIconPath(src) || isLocalUserIconPath(src) ? 'cover' : 'contain') }}
            src={src}
            alt={alt}
            loading={loading}
            decoding={decoding}
            fetchPriority={fetchPriority}
            onLoad={onLoad}
            onError={onError}
            adaptToTheme
            surfaceColor={normalized?.hasBackground ? normalized.backgroundColor : undefined}
          />
        </span>
      </span>
    </span>
  )
}
