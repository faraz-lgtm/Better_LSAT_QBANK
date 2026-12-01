import { useEffect, useState } from "react"
import { MessageCircle } from "lucide-react"
import { Link } from "react-router-dom"

import { Button } from "@/components/ui/button"
import {
  STUDENT_TUTORING_SESSIONS_ALL_HREF,
  STUDENT_TUTORING_SESSIONS_HREF,
} from "@/features/app-shell/student-nav-config"
import { formatStartsInLabel } from "@/features/dashboard/lib/free-plan-session-slot-format"
import type { FreePlanBookedSessionView } from "@/features/dashboard/hooks/use-free-plan-tutoring-sessions"
import { RescheduleSessionDialog } from "@/features/tutoring/components/reschedule-session-dialog"
import { SessionTranscriptViewer } from "@/features/tutoring/components/session-transcript-viewer"
import type { SessionTranscript, TutoringSessionSummary } from "@/features/tutoring/lib/types"
import type { createTutoringApi } from "@/lib/api/tutoring"

type TutoringApi = ReturnType<typeof createTutoringApi>

type FreePlanSessionTranscriptsSlotProps = {
  loading: boolean
  booked: FreePlanBookedSessionView | null
  transcript: SessionTranscript | null
  api: TutoringApi
  onRescheduled: () => void | Promise<void>
}

function FreePlanEmptyTranscriptsBanner() {
  return (
    <section className="flex w-full flex-col gap-[18px] rounded-2xl border border-[var(--primary)] bg-[var(--greyscale-0)] px-[22px] py-[18px] shadow-[0px_5px_5px_rgba(13,13,18,0.04),0px_4px_4px_rgba(13,13,18,0.02)] sm:flex-row sm:items-center">
      <div className="flex size-11 shrink-0 items-center justify-center rounded-[14px] bg-[var(--primary-25)]">
        <MessageCircle className="size-5 text-[var(--primary)]" strokeWidth={2} aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <p className="m-0 text-lg font-bold leading-[1.35] text-[var(--color-student-heading)]">
          No session transcripts yet
        </p>
        <p className="m-0 pt-0.5 text-sm leading-[1.5] tracking-[0.28px] text-[var(--greyscale-500)]">
          After each 1-on-1 session, your transcript and key takeaways show up here. Until then,
          browse real sessions from other students.
        </p>
      </div>
      <Button
        asChild
        className="h-10 shrink-0 rounded-[14px] border border-[var(--primary-border)] px-4 text-sm font-semibold tracking-[0.28px] shadow-[0px_1px_1px_rgba(13,13,18,0.06)]"
      >
        <Link to={STUDENT_TUTORING_SESSIONS_HREF}>Book Your First Session</Link>
      </Button>
    </section>
  )
}

function FreePlanUpcomingSessionBanner({
  session,
  onReschedule,
  onJoin,
}: {
  session: FreePlanBookedSessionView
  onReschedule: () => void
  onJoin: () => void
}) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  const startsIn = formatStartsInLabel(session.startsAt, now)

  return (
    <section
      className="flex w-full flex-col gap-[18px] rounded-2xl border border-[#cbdaf2] bg-[var(--greyscale-0)] p-[22px] sm:flex-row sm:items-start"
      data-testid="free-plan-upcoming-session-banner"
    >
      <div className="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-[#eef4fd]">
        <img
          src="/dashboard/session-calendar-check.svg"
          alt=""
          width={22}
          height={22}
          className="size-[22px]"
          aria-hidden
        />
      </div>

      <div className="min-w-0 flex-1 flex-col gap-2.5 sm:flex">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center rounded-full border border-[#cbdaf2] bg-[#eef4fd] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.66px] text-[#0b3c99]">
            Upcoming
          </span>
          <span className="text-[13px] font-medium text-[#5c6b84]">{startsIn}</span>
        </div>
        <h2 className="m-0 text-[17px] font-bold tracking-[-0.17px] text-[#0f2b5b]">
          Your session with {session.tutorName} is confirmed
        </h2>
        <div className="flex flex-wrap items-center gap-3.5 text-sm">
          <span className="font-semibold text-[#0f2b5b]">{session.whenLine}</span>
          <span className="size-1 rounded-[2px] bg-[#afbfd6]" aria-hidden />
          <span className="text-[#51617d]">{session.durationLabel}</span>
        </div>
        <p className="m-0 max-w-[640px] pt-0.5 text-[13px] leading-[19.5px] text-[#5c6b84]">
          Your transcript and key takeaways will appear right here a few minutes after the call ends.
        </p>
      </div>

      <div className="flex w-full shrink-0 flex-col gap-2.5 sm:w-[134px]">
        <Button
          type="button"
          className="h-12 rounded-[10px] px-4 text-base font-semibold tracking-[0.32px] shadow-[0px_1px_1px_rgba(13,13,18,0.06)]"
          onClick={onJoin}
        >
          Join Session
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-12 rounded-[10px] border-[var(--greyscale-100)] px-4 text-base font-semibold tracking-[0.32px] text-[var(--primary)] shadow-[0px_1px_2px_0px_rgba(13,13,18,0.06)] hover:text-white"
          onClick={onReschedule}
        >
          Reschedule
        </Button>
      </div>
    </section>
  )
}

function FreePlanCompletedTranscriptSection({
  transcript,
}: {
  transcript: SessionTranscript
}) {
  return (
    <section
      className="flex w-full flex-col gap-4 rounded-2xl border border-[#e4e9f2] bg-[var(--greyscale-0)] p-6"
      data-testid="free-plan-completed-transcript-section"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-lg font-bold leading-[1.35] text-[var(--color-student-heading)]">
          Last Sessions Transcript
        </h2>
        <Link
          to={STUDENT_TUTORING_SESSIONS_ALL_HREF}
          className="text-[13px] font-semibold text-[var(--primary)] hover:underline"
        >
          View all
        </Link>
      </div>
      <SessionTranscriptViewer transcript={transcript} />
    </section>
  )
}

function FreePlanSessionTranscriptsSlot({
  loading,
  booked,
  transcript,
  api,
  onRescheduled,
}: FreePlanSessionTranscriptsSlotProps) {
  const [rescheduleSession, setRescheduleSession] = useState<TutoringSessionSummary | null>(null)

  if (loading) {
    return (
      <section
        className="h-[84px] w-full animate-pulse rounded-2xl border border-[var(--greyscale-100)] bg-[var(--greyscale-25)]"
        aria-hidden
        data-testid="free-plan-session-slot-loading"
      />
    )
  }

  if (booked) {
    return (
      <>
        <FreePlanUpcomingSessionBanner
          session={booked}
          onReschedule={() => setRescheduleSession(booked.rescheduleSummary)}
          onJoin={() => {
            if (booked.joinUrl) {
              window.open(booked.joinUrl, "_blank", "noopener,noreferrer")
            }
          }}
        />
        <RescheduleSessionDialog
          open={Boolean(rescheduleSession)}
          onOpenChange={(open) => {
            if (!open) setRescheduleSession(null)
          }}
          session={rescheduleSession}
          api={api}
          timeZone={booked.timezone ?? undefined}
          onRescheduled={onRescheduled}
        />
      </>
    )
  }

  if (transcript) {
    return <FreePlanCompletedTranscriptSection transcript={transcript} />
  }

  return <FreePlanEmptyTranscriptsBanner />
}

export { FreePlanSessionTranscriptsSlot }
