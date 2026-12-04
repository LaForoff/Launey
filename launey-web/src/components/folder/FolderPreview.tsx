import { useRef } from 'react'
import type { UrlTile } from '../../types/space'
import { getTextIconDataUrl, getUrlTileDisplayIcon } from '../../lib/urlTile'
import { CustomizableIcon } from '../ui/CustomizableIcon'
import './FolderPreview.css'

interface FolderPreviewProps {
  items: UrlTile[]
  onReady?: () => void
}

export function FolderPreview({ items, onReady }: FolderPreviewProps) {
  const isThreeByThree = items.length > 4
  const previewItems = isThreeByThree ? items.slice(0, 9) : items.slice(0, 4)
  const previewModeClass = isThreeByThree ? 'folder-preview-nine' : 'folder-preview-four'
  const previewSignature = previewItems.map((item) => `${item.id}:${getUrlTileDisplayIcon(item).value}`).join('|')
  const readyItemsBySignatureRef = useRef(new Map<string, Set<string>>())

  function markItemReady(itemId: string) {
    const readyItems = readyItemsBySignatureRef.current.get(previewSignature) ?? new Set<string>()
    readyItems.add(itemId)
    readyItemsBySignatureRef.current.set(previewSignature, readyItems)

    if (readyItems.size >= previewItems.length) {
      onReady?.()
    }
  }

  return (
    <span className={`folder-preview ${previewModeClass}`} aria-hidden="true">
      <span className="folder-preview-surface" />
      {previewItems.map((item) => {
        const icon = getUrlTileDisplayIcon(item)
        const textIconDataUrl = icon.type === 'text' ? getTextIconDataUrl(icon.value) : null

        return (
          <span
            className="folder-preview-icon"
            key={item.id}
            style={{ '--preview-accent': item.accent } as React.CSSProperties}
          >
            <CustomizableIcon
              className="folder-preview-customizable-icon"
              src={icon.type === 'image' ? icon.value : textIconDataUrl ?? ''}
              customization={item.iconCustomization}
              alt=""
              loading="eager"
              decoding="async"
              fetchPriority="auto"
              onLoad={() => markItemReady(item.id)}
              onError={() => markItemReady(item.id)}
            />
          </span>
        )
      })}
    </span>
  )
}
