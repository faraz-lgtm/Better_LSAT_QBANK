import { useCallback, useEffect, useMemo, useState } from "react"

import {
  formatSessionDurationLabel,
  formatSessionWhenLine,
} from "@/features/dashboard/lib/free-plan-session-slot-format"
import type { SessionTranscript, TutoringSessionSummary } from "@/features/tutoring/lib/types"
import {
  createTutoringApi,
  type FreeStrategyCallDto,
  type TutoringSessionDto,
} from "@/lib/api/tutoring"
import { getSupabaseBrowserClient } from "@/lib/supabase/client"

export type FreePlanBookedSessionView = {
  id: string
  tutorName: string
  startsAt: string
  endsAt: string | null
  timezone: string | null
  joinUrl: string | null
  whenLine: string
  durationLabel: string
  rescheduleSummary: TutoringSessionSummary
}

function tutorInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

function toBookedFromStrategyCall(session: FreeStrategyCallDto): FreePlanBookedSessionView {
  return {
    id: session.id,
    tutorName: session.tutorName,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    timezone: session.timezone,
    joinUrl: session.joinUrl,
    whenLine: formatSessionWhenLine(session.startsAt, session.endsAt, session.timezone),
    durationLabel: formatSessionDurationLabel(session.startsAt, session.endsAt),
    rescheduleSummary: {
      id: session.id,
      month: "",
      day: "",
      title: session.title,
      whenLabel: `${session.dateLabel} · ${session.timeLabel}`,
      tutorName: session.tutorName,
      tutorInitials: tutorInitials(session.tutorName),
      focus: session.focus,
      action: "reschedule",
      joinUrl: session.joinUrl,
    },
  }
}

function toBookedFromNextSession(session: TutoringSessionDto): FreePlanBookedSessionView {
  return {
    id: session.id,
    tutorName: session.tutorName,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    timezone: null,
    joinUrl: session.joinUrl,
    whenLine: formatSessionWhenLine(session.startsAt, session.endsAt, null),
    durationLabel: formatSessionDurationLabel(session.startsAt, session.endsAt),
    rescheduleSummary: {
      id: session.id,
      month: session.month,
      day: session.day,
      title: session.title,
      whenLabel: session.whenLabel,
      tutorName: session.tutorName,
      tutorInitials: session.tutorInitials,
      focus: session.focus,
      action: "reschedule",
      joinUrl: session.joinUrl,
    },
  }
}

/** Shared tutoring status for free-plan dashboard upsell + transcript slot. */
export function useFreePlanTutoringSessions() {
  const api = useMemo(() => createTutoringApi(getSupabaseBrowserClient()), [])
  const [booked, setBooked] = useState<FreePlanBookedSessionView | null>(null)
  const [transcript, setTranscript] = useState<SessionTranscript | null>(null)
  /** True once the student has booked (upcoming or completed) — hide “haven’t booked” upsell. */
  const [hasBookedCall, setHasBookedCall] = useState(false)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(
    async (cancelled?: () => boolean) => {
      const data = await api.listSessions()
      if (cancelled?.()) return

      const bookedAlready =
        Boolean(data.nextSession) ||
        Boolean(data.freeStrategyCall) ||
        Boolean(data.hasBookedFreeStrategyCall)
      setHasBookedCall(bookedAlready)

      if (data.nextSession) {
        setBooked(toBookedFromNextSession(data.nextSession))
        setTranscript(null)
        return
      }

      if (data.freeStrategyCall && !data.freeStrategyCall.isCompleted) {
        setBooked(toBookedFromStrategyCall(data.freeStrategyCall))
        setTranscript(null)
        return
      }

      setBooked(null)

      const completedId =
        data.freeStrategyCall?.isCompleted
          ? data.freeStrategyCall.id
          : data.pastSessions.find(
              (s) => s.transcriptStatus === "ready" || s.recordingStatus === "ready",
            )?.id

      if (!completedId) {
        setTranscript(null)
        return
      }

      try {
        const t = await api.getTranscript(completedId)
        if (cancelled?.()) return
        setTranscript(t)
      } catch {
        if (cancelled?.()) return
        setTranscript(null)
      }
    },
    [api],
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void refresh(() => cancelled)
      .catch(() => {
        if (cancelled) return
        setBooked(null)
        setTranscript(null)
        setHasBookedCall(false)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [refresh])

  return {
    api,
    loading,
    booked,
    transcript,
    hasBookedCall,
    refresh,
  }
}
