const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Such as 1 Jan 2027, 9:55 AM. */
export function formatDate(iso: string, timeZone: string): string {
  let time = new Date(iso)
  let day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone }).format(time)
  return `${day}, ${clock(time, { hour: 'numeric', minute: '2-digit', timeZone })}`
}

/** Such as 9:55 AM, or 9 AM without minutes. */
export function clock(time: Date, options: Intl.DateTimeFormatOptions): string {
  // Some versions put a narrow space before AM and PM, which not every font has.
  return new Intl.DateTimeFormat('en-US', { ...options, hour12: true })
    .format(time)
    .replace(/\s/g, ' ')
}

/** The time zone of the user's browser, which it keeps in a cookie. Otherwise the shop's. */
export function userTimeZone(headers: Headers, shopTimeZone: string): string {
  let value = /(?:^|;\s*)tz=([\w%+-]+)/.exec(headers.get('Cookie') ?? '')?.[1]
  try {
    let timeZone = decodeURIComponent(value ?? '')
    if (!/^[A-Za-z]/.test(timeZone)) return shopTimeZone
    new Intl.DateTimeFormat('en', { timeZone })
    return timeZone
  } catch {
    return shopTimeZone
  }
}

/** Today in the time zone, as YYYY-MM-DD. */
export function today(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** YYYY-MM-DD, moved by a number of days. */
export function addDays(day: string, days: number): string {
  let time = Date.parse(`${day}T00:00:00Z`)
  return Number.isNaN(time) ? '' : new Date(time + days * 86_400_000).toISOString().slice(0, 10)
}

/** The moment a day starts in the time zone. Null when the text is not a date. */
export function startOfDay(day: string, timeZone: string, addDays = 0): string | null {
  if (!DAY.test(day)) return null
  let utc = Date.parse(`${day}T00:00:00Z`)
  if (Number.isNaN(utc)) return null
  utc += addDays * 86_400_000
  // Twice, because the offset at UTC midnight can differ from the one at local midnight.
  let time = utc - offset(utc, timeZone)
  return new Date(utc - offset(time, timeZone)).toISOString()
}

/** API filters for the from and to dates of the URL. Both days are included. */
export function dateRange(params: URLSearchParams, timeZone: string) {
  return {
    date_from: startOfDay(params.get('from') ?? '', timeZone),
    date_to: startOfDay(params.get('to') ?? '', timeZone, 1),
  }
}

function offset(time: number, timeZone: string): number {
  let parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(new Date(time))
      .map((part) => [part.type, Number(part.value)]),
  )
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - time
  )
}
