import type { ComponentProps } from "react"
import { render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { FreePlanSessionTranscriptsSlot } from "@/features/dashboard/components/free-plan-session-transcripts-slot"
import {
  STUDENT_TUTORING_SESSIONS_ALL_HREF,
  STUDENT_TUTORING_SESSIONS_HREF,
} from "@/features/app-shell/student-nav-config"
import type { FreePlanBookedSessionView } from "@/features/dashboard/hooks/use-free-plan-tutoring-sessions"
import type { SessionTranscript } from "@/features/tutoring/lib/types"

vi.mock("@/features/tutoring/components/session-transcript-viewer", () => ({
  SessionTranscriptViewer: ({ transcript }: { transcript: { title: string } }) => (
    <div data-testid="session-transcript-viewer">{transcript.title}</div>
  ),
}))

vi.mock("@/features/tutoring/components/reschedule-session-dialog", () => ({
  RescheduleSessionDialog: () => null,
}))

const api = {
  listSessions: vi.fn(),
  getTranscript: vi.fn(),
  listSlots: vi.fn(),
  rescheduleBooking: vi.fn(),
}

const bookedSession: FreePlanBookedSessionView = {
  id: "sess-1",
  tutorName: "Priya Nair",
  startsAt: "2026-12-02T10:30:00.000Z",
  endsAt: "2026-12-02T11:15:00.000Z",
  timezone: "Asia/Kolkata",
  joinUrl: null,
  whenLine: "Wed, 2 Dec · 4:00 – 4:45 PM IST",
  durationLabel: "45 min",
  rescheduleSummary: {
    id: "sess-1",
    month: "",
    day: "",
    title: "15-Minute Free Strategy Call",
    whenLabel: "Tue, Dec 2, 2026 · 4:00 PM · 45 min",
    tutorName: "Priya Nair",
    tutorInitials: "PN",
    focus: "15-Minute Free Strategy Call",
    action: "reschedule",
    joinUrl: null,
  },
}

const completedTranscript: SessionTranscript = {
  sessionId: "sess-done",
  title: "LR — Necessary Assumption",
  metaLabel: "Oct 29 · 58 min · with Maya Chen",
  takeaways: ["Use the negation test"],
  segments: [],
  lines: [],
  totalTime: "58:00",
  currentTime: "00:00",
  recordingUrl: null,
}

function renderSlot(
  overrides: Partial<ComponentProps<typeof FreePlanSessionTranscriptsSlot>> = {},
) {
  return render(
    <MemoryRouter>
      <FreePlanSessionTranscriptsSlot
        loading={false}
        booked={null}
        transcript={null}
        api={api as never}
        onRescheduled={vi.fn()}
        {...overrides}
      />
    </MemoryRouter>,
  )
}

describe("FreePlanSessionTranscriptsSlot", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("shows the empty transcripts banner when nothing is booked", () => {
    renderSlot()

    expect(screen.getByText("No session transcripts yet")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Book Your First Session" })).toHaveAttribute(
      "href",
      STUDENT_TUTORING_SESSIONS_HREF,
    )
  })

  it("shows the upcoming booked banner when a session is scheduled", () => {
    renderSlot({ booked: bookedSession })

    expect(screen.getByTestId("free-plan-upcoming-session-banner")).toBeInTheDocument()
    expect(screen.getByText("Upcoming")).toBeInTheDocument()
    expect(screen.getByText("Your session with Priya Nair is confirmed")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Join Session" })).toBeEnabled()
    expect(screen.queryByText("Opens 10 min before")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Reschedule" })).toBeInTheDocument()
    expect(screen.queryByText("No session transcripts yet")).not.toBeInTheDocument()
  })

  it("shows the completed transcript section when a transcript is ready", async () => {
    renderSlot({ transcript: completedTranscript })

    await waitFor(() => {
      expect(screen.getByTestId("free-plan-completed-transcript-section")).toBeInTheDocument()
    })
    expect(screen.getByText("Last Sessions Transcript")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "View all" })).toHaveAttribute(
      "href",
      STUDENT_TUTORING_SESSIONS_ALL_HREF,
    )
    expect(screen.getByTestId("session-transcript-viewer")).toHaveTextContent(
      "LR — Necessary Assumption",
    )
    expect(screen.queryByText("No session transcripts yet")).not.toBeInTheDocument()
  })
})
