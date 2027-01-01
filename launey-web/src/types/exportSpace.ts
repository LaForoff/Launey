import type {IconCustomization, SpaceBackground} from './space'

export interface LauneyExportUrlItem {
    type: 'url'
    id: string
    title: string
    url: string
    accent?: string
    appStoreBundleId?: string
    icon: string
    addFrame: boolean
    iconCustomization?: IconCustomization
    restoreOrigin?: {
        spaceId: string
        tileIndex: number
    }
}

export interface LauneyExportFolderItem {
    type: 'folder'
    id: string
    title: string
    icon?: string
    accent?: string
    items: LauneyExportUrlItem[]
}

export interface LauneyExportSpace {
    id: string
    title: string
    background?: SpaceBackground
    items: Array<LauneyExportUrlItem | LauneyExportFolderItem>
}
