import type { AppSettings } from './settingsApi'
import type { LauneyExportFile, LauneyExportSpace } from './launeySync'

interface ExportResponse {
  file: LauneyExportFile
}

interface ImportResponse {
  ok: boolean
  spaces: LauneyExportSpace[]
  activeSpaceId: string
  settings: AppSettings
  warnings?: string[]
}

export interface ICloudSyncStatus {
  enabled: boolean
  message: string
  updatedAt: string | null
  folderPath: string | null
}

export async function getICloudSyncStatus() {
  const response = await fetch('/api/icloud-drive/status')
  if (!response.ok) throw new Error('icloud-unavailable')
  return (await response.json()) as ICloudSyncStatus
}

export async function selectICloudDriveFolder() {
  const response = await fetch('/api/icloud-drive/select', { method: 'POST' })
  if (!response.ok) throw new Error('icloud-folder-failed')
  return (await response.json()) as ICloudSyncStatus
}

export async function pushLauneyDataToICloud(payload: {
  spaces: LauneyExportSpace[]
  activeSpaceId: string
  settings: AppSettings
}) {
  const response = await fetch('/api/icloud-drive/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw new Error('icloud-push-failed')
  return (await response.json()) as ICloudSyncStatus
}

export async function pullLauneyDataFromICloud() {
  const response = await fetch('/api/icloud-drive/pull')
  if (!response.ok) throw new Error(response.status === 404 ? 'icloud-empty' : 'icloud-pull-failed')
  return (await response.json()) as { file: LauneyExportFile; updatedAt: string | null }
}

export async function exportLauneyData(payload: {
  spaces: LauneyExportSpace[]
  activeSpaceId: string
  settings: AppSettings
}) {
  const response = await fetch('/api/export', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    throw new Error('export-failed')
  }

  const file = (await response.json()) as LauneyExportFile
  return { file } satisfies ExportResponse
}

export async function createAutomaticBackup(payload: {
  spaces: LauneyExportSpace[]
  activeSpaceId: string
  settings: AppSettings
}) {
  const response = await fetch('/api/automatic-backup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Launey-Backup': '1' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw new Error('automatic-backup-failed')
}

export async function openAutomaticBackupFolder() {
  const response = await fetch('/api/automatic-backup/open', {
    method: 'POST', headers: { 'X-Launey-Backup': '1' },
  })
  if (!response.ok) throw new Error('backup-folder-unavailable')
}

export interface AutomaticBackupStatus {
  folderPath: string
  backups: Array<{ name: string; createdAt: string }>
}

export async function listAutomaticBackups(): Promise<AutomaticBackupStatus> {
  const response = await fetch('/api/automatic-backup/list', { method: 'POST', headers: { 'X-Launey-Backup': '1' } })
  if (!response.ok) throw new Error('backup-list-unavailable')
  return await response.json() as AutomaticBackupStatus
}

export async function readAutomaticBackup(name: string): Promise<LauneyExportFile> {
  const response = await fetch('/api/automatic-backup/read', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Launey-Backup': '1' }, body: JSON.stringify({ name }),
  })
  if (!response.ok) throw new Error('backup-unavailable')
  return await response.json() as LauneyExportFile
}

export async function unpackAutomaticBackup(file: File): Promise<LauneyExportFile> {
  const response = await fetch('/api/automatic-backup/unpack', {
    method: 'POST', headers: { 'Content-Type': 'application/zip', 'X-Launey-Backup': '1' }, body: file,
  })
  if (!response.ok) throw new Error('invalid-backup-archive')
  return await response.json() as LauneyExportFile
}

export async function importLauneyData(file: LauneyExportFile) {
  const response = await fetch('/api/import', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file }),
  })

  if (!response.ok) {
    throw new Error('import-failed')
  }

  return (await response.json()) as ImportResponse
}

export function downloadLauneyExport(file: LauneyExportFile) {
  const datePart = new Date().toISOString().slice(0, 10)
  const blob = new Blob([`${JSON.stringify(file, null, 2)}\n`], {
    type: 'application/json',
  })
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = `launey-export-${datePart}.launeyexport`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(objectUrl)
}
