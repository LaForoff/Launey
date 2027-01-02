import type {AppSettings} from './settingsApi'
import type {FolderTile, Space, UrlTile} from '../types/space'
import type {LauneyExportUrlItem, LauneyExportFolderItem, LauneyExportSpace} from '../types/exportSpace'

export type {LauneyExportUrlItem, LauneyExportFolderItem, LauneyExportSpace} from '../types/exportSpace'

export interface LauneyExportFile {
    version: number
    app: 'Launey'
    exportedAt: string
    settings: AppSettings
    spaces: LauneyExportSpace[]
    activeSpaceId: string
    assets: {
        icons: Record<string, { mimeType: string; data: string }>
        backgrounds?: Record<string, { mimeType: string; data: string }>
    }
    warnings?: string[]
}

export function toLauneyExportSpaces(spaces: Space[]): LauneyExportSpace[] {
    return spaces.map((space) => ({
        id: space.id,
        title: space.title,
        background: space.background,
        items: space.tiles.map((tile) =>
            tile.kind === 'folder'
                ? {
                    type: 'folder',
                    id: tile.id,
                    title: tile.title,
                    icon: tile.icon,
                    accent: tile.accent,
                    items: tile.items.map(toUrlItem),
                }
                : toUrlItem(tile),
        ),
    }))
}

function toUrlItem(tile: UrlTile): LauneyExportUrlItem {
    return {
        type: 'url',
        id: tile.id,
        title: tile.title,
        url: tile.href,
        icon: tile.icon,
        accent: tile.accent,
        appStoreBundleId: tile.appStoreBundleId,
        addFrame: tile.addFrame ?? true,
        iconCustomization: tile.iconCustomization,
        restoreOrigin: tile.restoreOrigin,
    }
}

export function fromLauneyExportSpaces(spaces: LauneyExportSpace[]): Space[] {
    return spaces.map((space) => ({
        id: space.id,
        title: space.title,
        background: space.background,
        tiles: space.items.map((item) => (item.type === 'folder' ? fromFolderItem(item) : fromUrlItem(item))),
    }))
}

function fromFolderItem(item: LauneyExportFolderItem): FolderTile {
    return {
        kind: 'folder',
        id: item.id,
        title: item.title,
        accent: item.accent ?? '#8fb8ff',
        icon: item.icon ?? '',
        items: item.items.map(fromUrlItem),
    }
}

function fromUrlItem(item: LauneyExportUrlItem): UrlTile {
    return {
        kind: 'url',
        id: item.id,
        title: item.title,
        href: item.url,
        appStoreBundleId: item.appStoreBundleId,
        accent: item.accent ?? '#8fb8ff',
        icon: item.icon,
        addFrame: item.addFrame,
        iconCustomization: item.iconCustomization,
        restoreOrigin: item.restoreOrigin,
    }
}
