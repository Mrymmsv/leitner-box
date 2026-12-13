const numberFormatter = new Intl.NumberFormat('fa-IR')
const dateFormatter = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' })
const dateTimeFormatter = new Intl.DateTimeFormat('fa-IR', {
  dateStyle: 'medium',
  timeStyle: 'short',
})
const clockPartFormatter = new Intl.NumberFormat('fa-IR', {
  minimumIntegerDigits: 2,
  useGrouping: false,
})

export function formatNumber(value: number): string {
  return numberFormatter.format(value)
}

export function formatDate(epochMs: number): string {
  return dateFormatter.format(new Date(epochMs))
}

export function formatDateTime(epochMs: number): string {
  return dateTimeFormatter.format(new Date(epochMs))
}

function formatClock(totalSeconds: number): string {
  const safeSeconds = Math.max(0, totalSeconds)
  const minutes = Math.floor(safeSeconds / 60)
  const seconds = safeSeconds % 60
  return `${clockPartFormatter.format(minutes)}:${clockPartFormatter.format(seconds)}`
}

export function formatDuration(durationMs: number): string {
  return formatClock(Math.round(durationMs / 1000))
}

export function formatRemainingSeconds(remainingMs: number): string {
  return formatClock(Math.ceil(remainingMs / 1000))
}
