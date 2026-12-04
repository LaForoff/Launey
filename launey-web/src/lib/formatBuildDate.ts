export function formatDateTime(isoString: string | null) {
  if (!isoString) {
    return '—'
  }

  const date = new Date(isoString)

  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  // Sync timestamps are ISO UTC values. Display them in the Mac's current
  // time zone rather than showing their raw UTC clock time.
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const year = date.getFullYear()
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')

  return `${day}.${month}.${year} ${hours}:${minutes}`
}

export const formatBuildDate = formatDateTime
