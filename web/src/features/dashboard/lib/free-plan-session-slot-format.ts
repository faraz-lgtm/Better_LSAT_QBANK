export function sessionDurationMinutes(startsAt: string, endsAt: string | null): number {
  const start = new Date(startsAt).getTime()
  if (!endsAt) return 15
  const end = new Date(endsAt).getTime()
  const mins = Math.round((end - start) / 60_000)
  return mins > 0 ? mins : 15
}

export function formatSessionDurationLabel(startsAt: string, endsAt: string | null): string {
  return `${sessionDurationMinutes(startsAt, endsAt)} min`
}


export function formatSessionWhenLine(
  startsAt: string,
  endsAt: string | null,
  timeZone: string | null,
): string {
  const start = new Date(startsAt)
  const tz = timeZone?.trim() || undefined
  const opts: Intl.DateTimeFormatOptions = tz ? { timeZone: tz } : {}

  try {
    const dateParts = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      day: "numeric",
      month: "short",
      ...opts,
    }).formatToParts(start)
    const weekday = dateParts.find((p) => p.type === "weekday")?.value ?? ""
    const month = dateParts.find((p) => p.type === "month")?.value ?? ""
    const day = dateParts.find((p) => p.type === "day")?.value ?? ""
    const datePart = weekday && month && day ? `${weekday}, ${day} ${month}` : `${weekday} ${month} ${day}`

    const startTime = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      ...opts,
    }).format(start)

    let timePart = startTime
    if (endsAt) {
      const end = new Date(endsAt)
      const endTime = new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
        ...opts,
      }).format(end)
      const startHasMeridiem = /[AP]M/i.test(startTime)
      const endHasMeridiem = /[AP]M/i.test(endTime)
      if (startHasMeridiem && endHasMeridiem) {
        const startClock = startTime.replace(/\s*[AP]M/i, "").trim()
        timePart = `${startClock} – ${endTime}`
      } else {
        timePart = `${startTime} – ${endTime}`
      }
    }

    const tzParts = new Intl.DateTimeFormat("en-US", {
      timeZoneName: "short",
      ...(tz ? { timeZone: tz } : {}),
    }).formatToParts(start)
    const tzAbbr = tzParts.find((p) => p.type === "timeZoneName")?.value ?? ""

    return tzAbbr ? `${datePart} · ${timePart} ${tzAbbr}` : `${datePart} · ${timePart}`
  } catch {
    return startsAt
  }
}

export function formatStartsInLabel(startsAt: string, now = new Date()): string {
  const start = new Date(startsAt).getTime()
  const diffMs = start - now.getTime()
  if (diffMs <= 0) return "Starting now"

  const mins = Math.round(diffMs / 60_000)
  if (mins < 60) return `Starts in ${mins} min`

  const hours = Math.round(diffMs / 3_600_000)
  if (hours < 48) return `Starts in ${hours} hour${hours === 1 ? "" : "s"}`

  const days = Math.round(diffMs / 86_400_000)
  return `Starts in ${days} day${days === 1 ? "" : "s"}`
}
