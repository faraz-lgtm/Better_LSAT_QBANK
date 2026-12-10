import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  FREE_START_FULL_HREF,
  FREE_START_MINI_HREF,
  FreePlanDashboard,
} from "@/features/dashboard/components/free-plan-dashboard"
import { GuestPricingModalProvider } from "@/features/guest/pricing/guest-pricing-modal-provider"
import {
  DIAGNOSTIC_ATTEMPT_HISTORY_STORAGE_KEY,
  type GuestDiagnosticResult,
} from "@/features/guest/diagnostic/guest-diagnostic-result-storage"
import { STUDENT_FREE_STRATEGY_CALL_HREF } from "@/features/app-shell/student-nav-config"
import { PREP_COURSE_ESSENTIALS_SLUG } from "@/features/prep-course/lib/prep-course-nav"

const openPricingModal = vi.fn()
const openLockedContentModal = vi.fn()
const listSessions = vi.fn()
const getCourse = vi.fn()

vi.mock("@/features/guest/pricing/guest-pricing-modal-provider", async () => {
  const actual = await vi.importActual<typeof import("@/features/guest/pricing/guest-pricing-modal-provider")>(
    "@/features/guest/pricing/guest-pricing-modal-provider",
  )
  return {
    ...actual,
    useGuestPricingModal: () => ({
      openPricingModal,
      openLockedContentModal,
      closePricingModal: vi.fn(),
    }),
  }
})

vi.mock("@/lib/api/tutoring", () => ({
  createTutoringApi: () => ({
    listSessions,
    getTranscript: vi.fn(),
    listSlots: vi.fn(),
    rescheduleBooking: vi.fn(),
  }),
}))

vi.mock("@/lib/api/prep-course", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/prep-course")>("@/lib/api/prep-course")
  return {
    ...actual,
    createPrepCourseApi: () => ({
      getCourse,
      listCourses: vi.fn(),
      completeLesson: vi.fn(),
      setModuleBookmark: vi.fn(),
      setLessonBookmark: vi.fn(),
    }),
  }
})

vi.mock("@/lib/supabase/client", () => ({
  getSupabaseBrowserClient: () => ({}),
}))

function prepCourseFixture(completedLessonSlugs: string[] = []) {
  return {
    course: {
      id: "course-1",
      slug: PREP_COURSE_ESSENTIALS_SLUG,
      title: "LSAT Essential Course",
      description: null,
      is_published: true,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    lessons: [],
    curriculum: {
      modules: [
        {
          id: "mod-kickoff",
          course_id: "course-1",
          title: "The Kickoff",
          sort_order: 1,
          duration_minutes: null,
          sections: [
            {
              id: "sec-1",
              module_id: "mod-kickoff",
              title: "General",
              sort_order: 1,
              duration_minutes: null,
              lessons: [
                {
                  id: "l1",
                  course_id: "course-1",
                  slug: "welcome",
                  title: "Welcome to the Arena",
                  lesson_type: "video" as const,
                  sort_order: 1,
                  summary: null,
                  duration_minutes: 12,
                  video_url: null,
                  text_content: null,
                  is_published: true,
                  created_at: "2026-01-01T00:00:00.000Z",
                  updated_at: "2026-01-01T00:00:00.000Z",
                },
                {
                  id: "l2",
                  course_id: "course-1",
                  slug: "arena-2",
                  title: "Second lesson",
                  lesson_type: "video" as const,
                  sort_order: 2,
                  summary: null,
                  duration_minutes: 12,
                  video_url: null,
                  text_content: null,
                  is_published: true,
                  created_at: "2026-01-01T00:00:00.000Z",
                  updated_at: "2026-01-01T00:00:00.000Z",
                },
              ],
            },
          ],
        },
        {
          id: "mod-anatomy",
          course_id: "course-1",
          title: "The Anatomy of an Argument",
          sort_order: 2,
          duration_minutes: null,
          sections: [
            {
              id: "sec-2",
              module_id: "mod-anatomy",
              title: "General",
              sort_order: 1,
              duration_minutes: null,
              lessons: [
                {
                  id: "l3",
                  course_id: "course-1",
                  slug: "anatomy-1",
                  title: "Anatomy intro",
                  lesson_type: "video" as const,
                  sort_order: 1,
                  summary: null,
                  duration_minutes: 10,
                  video_url: null,
                  text_content: null,
                  is_published: true,
                  created_at: "2026-01-01T00:00:00.000Z",
                  updated_at: "2026-01-01T00:00:00.000Z",
                },
              ],
            },
          ],
        },
        {
          id: "mod-language",
          course_id: "course-1",
          title: "The LSAT Language",
          sort_order: 3,
          duration_minutes: null,
          sections: [
            {
              id: "sec-3",
              module_id: "mod-language",
              title: "General",
              sort_order: 1,
              duration_minutes: null,
              lessons: [
                {
                  id: "l4",
                  course_id: "course-1",
                  slug: "lang-1",
                  title: "Language intro",
                  lesson_type: "video" as const,
                  sort_order: 1,
                  summary: null,
                  duration_minutes: 10,
                  video_url: null,
                  text_content: null,
                  is_published: true,
                  created_at: "2026-01-01T00:00:00.000Z",
                  updated_at: "2026-01-01T00:00:00.000Z",
                },
              ],
            },
          ],
        },
      ],
    },
    completedLessonSlugs,
    moduleStats: [
      { moduleId: "mod-kickoff", lessonCount: 2, totalMinutes: 24 },
      { moduleId: "mod-anatomy", lessonCount: 1, totalMinutes: 10 },
      { moduleId: "mod-language", lessonCount: 1, totalMinutes: 10 },
    ],
    hydratedModuleIds: ["mod-kickoff", "mod-anatomy", "mod-language"],
    bookmarks: { moduleIds: [], lessonSlugs: [] },
  }
}

function sampleAttempt(overrides: Partial<GuestDiagnosticResult> = {}): GuestDiagnosticResult {
  return {
    id: "attempt-1",
    intentId: "quick",
    completedAt: "2026-10-08T12:00:00.000Z",
    diagnosticNumber: 1,
    scaledScore: 122,
    scaledScoreLow: 120,
    scaledScoreHigh: 124,
    scaledScoreLabel: "120–124",
    percentile: 1,
    percentileLow: 1,
    percentileHigh: 2,
    percentileLabel: "1st–2nd",
    correctCount: 0,
    questionCount: 25,
    outcomes: [],
    ...overrides,
  }
}

function renderFreeDashboard(firstName = "Daniyal") {
  return render(
    <MemoryRouter>
      <GuestPricingModalProvider>
        <FreePlanDashboard firstName={firstName} />
      </GuestPricingModalProvider>
    </MemoryRouter>,
  )
}

describe("FreePlanDashboard", () => {
  beforeEach(() => {
    openPricingModal.mockReset()
    openLockedContentModal.mockReset()
    listSessions.mockReset()
    getCourse.mockReset()
    listSessions.mockResolvedValue({
      hasActivePackage: false,
      hasBookedFreeStrategyCall: false,
      freeStrategyCall: null,
      nextSession: null,
      upcomingSessions: [],
      pastSessions: [],
      activePackage: null,
    })
    getCourse.mockResolvedValue(prepCourseFixture())
    window.localStorage.clear()
    window.sessionStorage.clear()
  })

  it("renders the Figma free-plan welcome, upgrade banner, and diagnostic CTAs", () => {
    renderFreeDashboard()

    expect(screen.getByRole("heading", { level: 1, name: "Welcome back, Daniyal" })).toBeInTheDocument()
    expect(
      screen.getByText("Take a free diagnostic to see which question types are costing you the most points."),
    ).toBeInTheDocument()
    expect(screen.getByText("Unlock full practice and analytics")).toBeInTheDocument()
    expect(
      screen.getByText("Choose the access period that fits your prep timeline. Your tools stay the same."),
    ).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: "Compare Plans" }).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole("heading", { name: "Start a diagnostic" })).toBeInTheDocument()

    const fullLink = screen.getByRole("link", { name: /Start full section/i })
    const miniLink = screen.getByRole("link", { name: /Start mini/i })
    expect(fullLink).toHaveAttribute("href", FREE_START_FULL_HREF)
    expect(miniLink).toHaveAttribute("href", FREE_START_MINI_HREF)
    expect(screen.getByText("Quick baseline")).toBeInTheDocument()
    expect(screen.getByText("Deeper performance view")).toBeInTheDocument()
    expect(screen.getByText("Recommended")).toBeInTheDocument()
  })

  it("renders tutoring upsell, continue learning, transcripts, and LSAC license", async () => {
    renderFreeDashboard()

    expect(await screen.findByText("You haven't booked a session yet")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Book My Free Strategy Call" })).toHaveAttribute(
      "href",
      STUDENT_FREE_STRATEGY_CALL_HREF,
    )
    expect(screen.getByRole("heading", { name: "Continue learning" })).toBeInTheDocument()
    expect(await screen.findByText("LSAT Essentials Course")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Start course/i })).toHaveAttribute(
      "href",
      `/app/prep-course/${PREP_COURSE_ESSENTIALS_SLUG}`,
    )
    expect(getCourse).toHaveBeenCalledWith(PREP_COURSE_ESSENTIALS_SLUG, { hydrate: "all" })
    expect(await screen.findByText("No session transcripts yet")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Book Your First Session" })).toBeInTheDocument()
  })

  it("reflects prep-course completion progress in continue learning", async () => {
    getCourse.mockResolvedValue(prepCourseFixture(["welcome"]))
    renderFreeDashboard()

    const section = await screen.findByTestId("free-plan-continue-learning")
    expect(within(section).getByText("25%")).toBeInTheDocument()
    expect(within(section).getByText(/25% complete/)).toBeInTheDocument()
    expect(within(section).getByRole("link", { name: /Continue course/i })).toBeInTheDocument()
    expect(within(section).getByText("Second lesson")).toBeInTheDocument()
    expect(within(section).getByText("1 of 2 lessons")).toBeInTheDocument()
    expect(within(section).getByText("50%")).toBeInTheDocument()
  })

  it("hides the tutoring upsell when a call is already booked", async () => {
    listSessions.mockResolvedValue({
      hasActivePackage: false,
      hasBookedFreeStrategyCall: true,
      freeStrategyCall: {
        id: "sess-1",
        status: "scheduled",
        isCompleted: false,
        tutorName: "Priya Nair",
        joinUrl: "https://zoom.example/j/1",
        startsAt: "2026-12-02T10:30:00.000Z",
        endsAt: "2026-12-02T11:15:00.000Z",
        timezone: "Asia/Kolkata",
        dateLabel: "Tue, Dec 2, 2026",
        timeLabel: "4:00 PM · 45 min",
        timezoneLabel: "Asia/Kolkata (GMT+5:30)",
        focus: "15-Minute Free Strategy Call",
        title: "15-Minute Free Strategy Call",
        transcriptStatus: "none",
        recordingStatus: "none",
        customerEmail: "a@b.com",
      },
      nextSession: null,
      upcomingSessions: [],
      pastSessions: [],
      activePackage: null,
    })

    renderFreeDashboard()

    expect(await screen.findByText("Your session with Priya Nair is confirmed")).toBeInTheDocument()
    expect(screen.queryByText("You haven't booked a session yet")).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Book My Free Strategy Call" })).not.toBeInTheDocument()
  })

  it("opens the pricing modal from Compare Plans and locked modules", async () => {
    const user = userEvent.setup()
    renderFreeDashboard()

    await user.click(screen.getAllByRole("button", { name: "Compare Plans" })[0])
    expect(openPricingModal).toHaveBeenCalledTimes(1)

    expect(await screen.findByRole("button", { name: /The LSAT Language/i })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /The LSAT Language/i }))
    expect(openLockedContentModal).toHaveBeenCalledWith("courses")
  })

  it("shows locked analytics teasers with empty placeholders (no metric text)", () => {
    renderFreeDashboard()

    expect(screen.getByText("Total Study Time")).toBeInTheDocument()
    expect(screen.getByText("Performance Overview")).toBeInTheDocument()
    expect(screen.queryByText("Per question")).not.toBeInTheDocument()

    // No fake placeholders that look like real data.
    expect(screen.queryByText("Across 50 practice tests")).not.toBeInTheDocument()
    expect(screen.queryByText("+14 this week")).not.toBeInTheDocument()
    expect(screen.queryByText("Needs improvement")).not.toBeInTheDocument()

    const skeletons = screen.getAllByTestId("locked-metric-skeleton")
    expect(skeletons).toHaveLength(9)
    for (const skeleton of skeletons) {
      expect(skeleton.textContent).toBe("")
    }

    // No numeric teaser values in the DOM — placeholders must reveal nothing.
    expect(screen.queryByText("142h")).not.toBeInTheDocument()
    expect(screen.queryByText("169")).not.toBeInTheDocument()
    expect(screen.queryByText("98th")).not.toBeInTheDocument()
    expect(screen.queryByText("64%")).not.toBeInTheDocument()
  })

  it("lists diagnostic history and filters by kind", async () => {
    const user = userEvent.setup()
    window.localStorage.setItem(
      DIAGNOSTIC_ATTEMPT_HISTORY_STORAGE_KEY,
      JSON.stringify([
        sampleAttempt(),
        sampleAttempt({
          id: "attempt-2",
          intentId: "mini",
          diagnosticNumber: 1,
          questionCount: 10,
          correctCount: 3,
          scaledScoreLabel: "145–149",
        }),
      ]),
    )

    renderFreeDashboard()

    expect(screen.getByText("Full section diagnostic #1")).toBeInTheDocument()
    expect(screen.getByText("Mini diagnostic #1")).toBeInTheDocument()

    const tablist = screen.getByRole("tablist", { name: "Filter diagnostics" })
    await user.click(within(tablist).getByRole("tab", { name: "Mini" }))

    expect(screen.queryByText("Full section diagnostic #1")).not.toBeInTheDocument()
    expect(screen.getByText("Mini diagnostic #1")).toBeInTheDocument()

    await user.click(within(tablist).getByRole("tab", { name: "Full section" }))
    expect(screen.getByText("Full section diagnostic #1")).toBeInTheDocument()
    expect(screen.queryByText("Mini diagnostic #1")).not.toBeInTheDocument()
  })
})
