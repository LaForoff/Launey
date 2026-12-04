import type { Space, UrlTile } from '../types/space'

/** Remember where a shortcut was before it entered a folder. */
export function rememberFolderOrigin(tile: UrlTile, spaceId: string, tileIndex: number): UrlTile {
  return { ...tile, restoreOrigin: { spaceId, tileIndex } }
}

/** Restore shortcuts to existing origin spaces, falling back to the folder's space. */
export function restoreFolderItems(spaces: Space[], items: UrlTile[], fallbackSpaceId: string, fallbackIndex?: number): Space[] {
  const spaceIds = new Set(spaces.map((space) => space.id))
  const grouped = new Map<string, Array<{ tile: UrlTile; index: number | undefined; order: number }>>()
  items.forEach((item, order) => {
    const origin = item.restoreOrigin
    const hasOrigin = Boolean(origin && spaceIds.has(origin.spaceId) && Number.isInteger(origin.tileIndex) && origin.tileIndex >= 0)
    const destination = hasOrigin ? origin!.spaceId : fallbackSpaceId
    const index = hasOrigin ? origin!.tileIndex : fallbackIndex === undefined ? undefined : fallbackIndex + order
    const entries = grouped.get(destination) ?? []
    entries.push({ tile: { ...item, restoreOrigin: undefined }, index, order })
    grouped.set(destination, entries)
  })
  return spaces.map((space) => {
    const entries = grouped.get(space.id)
    if (!entries) return space
    const tiles = [...space.tiles]
    entries.sort((a, b) => (a.index ?? Infinity) - (b.index ?? Infinity) || a.order - b.order)
    for (const entry of entries) {
      const index = entry.index === undefined ? tiles.length : Math.min(entry.index, tiles.length)
      tiles.splice(index, 0, entry.tile)
    }
    return { ...space, tiles }
  })
}
