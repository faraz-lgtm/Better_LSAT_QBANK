import { render, screen, waitFor } from "@testing-library/react"
import type { ComponentProps } from "react"
import { MemoryRouter } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AnalyticsInsightsFreePreview } from "./analytics-insights-free-preview"

const listSessions = vi.fn()

vi.mock("@/lib/api/tutoring", () => ({
  createTutoringApi: () => ({
    listSessions,
    getTranscript: vi.fn(),
    listSlots: vi.fn(),
    rescheduleBooking: vi.fn(),
  }),
}))

vi.mock("@/lib/supabase/client", () => ({
  getSupabaseBrowserClient: () => ({}),
}))

function renderPreview(props: ComponentProps<typeof AnalyticsInsightsFreePreview>) {
  return render(
    <MemoryRouter>
      <AnalyticsInsightsFreePreview {...props} />
    </MemoryRouter>,
  )
}

describe("AnalyticsInsightsFreePreview", () => {
  beforeEach(() => {
    listSessions.mockReset()
    listSessions.mockResolvedValue({
      hasActivePackage: false,
      hasBookedFreeStrategyCall: false,
      freeStrategyCall: null,
      nextSession: null,
      upcomingSessions: [],
      pastSessions: [],
      activePackage: null,
    })
  })

  it("shows overview EXAMPLE stats with locks and practice CTAs for free users", async () => {
    renderPreview({ variant: "overview", mode: "free", onLockedAction: () => undefined })

    expect(screen.getByTestId("analytics-insights-free-preview")).toHaveAttribute(
      "data-variant",
      "overview",
    )
    expect(screen.getByTestId("analytics-insights-free-preview")).toHaveAttribute(
      "data-mode",
      "free",
    )
    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument()
    expect(screen.getByTestId("analytics-overview-example-stats")).toBeInTheDocument()
    expect(screen.getByText("EXAMPLE")).toBeInTheDocument()
    expect(screen.getByText("Best Score")).toBeInTheDocument()
    expect(screen.getByText("Average Score")).toBeInTheDocument()
    expect(screen.getByText("164")).toBeInTheDocument()
    expect(screen.getByText("158")).toBeInTheDocument()
    expect(screen.getByText("88th percentile")).toBeInTheDocument()
    expect(screen.getByText("Logical Reasoning Avg")).toBeInTheDocument()
    expect(screen.getByText("Reading Comp Avg")).toBeInTheDocument()
    expect(screen.getByText("-6")).toBeInTheDocument()
    expect(screen.getByText("-5")).toBeInTheDocument()
    expect(screen.getByText("1:24")).toBeInTheDocument()
    expect(screen.getByText("78%")).toBeInTheDocument()
    expect(
      screen.getByTestId("analytics-overview-example-stats").querySelectorAll('img[src*="stat-lock-icon"]').length,
    ).toBe(6)
    expect(screen.getByText("Start practicing to see your data")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Take the Diagnostic Test" })).toHaveAttribute(
      "href",
      "/intent",
    )
    expect(await screen.findByRole("link", { name: "Book Your Free 15-Minute Call" })).toHaveAttribute(
      "href",
      "/app/free-strategy-call",
    )
    expect(screen.queryByTestId("analytics-overview-lsac-link-panel")).not.toBeInTheDocument()
  })

  it("hides Book Your Free 15-Minute Call when a strategy call is already booked", async () => {
    listSessions.mockResolvedValue({
      hasActivePackage: false,
      hasBookedFreeStrategyCall: true,
      freeStrategyCall: {
        id: "call-1",
        title: "Free Strategy Call",
        tutorName: "Alex",
        startsAt: "2026-04-01T15:00:00.000Z",
        endsAt: "2026-04-01T15:15:00.000Z",
        timezone: "America/New_York",
        joinUrl: "https://example.com/join",
        dateLabel: "Apr 1",
        timeLabel: "11:00 AM",
        focus: "Strategy",
        isCompleted: false,
      },
      nextSession: null,
      upcomingSessions: [],
      pastSessions: [],
      activePackage: null,
    })

    renderPreview({ variant: "overview", mode: "free", onLockedAction: () => undefined })

    expect(screen.getByText("Start practicing to see your data")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Take the Diagnostic Test" })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "Book Your Free 15-Minute Call" })).not.toBeInTheDocument()
    })
  })

  it("shows overview EXAMPLE stats without locks and Link LSAC CTA for Premium LSAC-setup", async () => {
    renderPreview({ variant: "overview", mode: "lsac-setup", onLockedAction: () => undefined })

    expect(screen.getByTestId("analytics-insights-free-preview")).toHaveAttribute(
      "data-mode",
      "lsac-setup",
    )
    expect(screen.getByTestId("analytics-overview-example-stats")).toBeInTheDocument()
    expect(screen.getByText("164")).toBeInTheDocument()
    expect(
      screen.getByTestId("analytics-overview-example-stats").querySelectorAll('img[src*="stat-lock-icon"]').length,
    ).toBe(0)
    expect(screen.getByTestId("analytics-overview-lsac-link-panel")).toBeInTheDocument()
    expect(screen.getByText("PREMIUM")).toBeInTheDocument()
    expect(screen.getByText("Link your LSAC account to see your data")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Link LSAC account" })).toHaveAttribute(
      "href",
      "/app/lsac-link-step",
    )
    expect(await screen.findByRole("link", { name: "Book Your Free 15-Minute Call" })).toHaveAttribute(
      "href",
      "/app/free-strategy-call",
    )
    expect(
      screen.getByText(
        /Takes about 2 minutes\. The LawHub fee goes to LSAC/,
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText("Start practicing to see your data")).not.toBeInTheDocument()
  })

  it("shows drills EXAMPLE stats with locks and practice CTAs for free users", () => {
    renderPreview({ variant: "drills", mode: "free", onLockedAction: () => undefined })

    expect(screen.getByTestId("analytics-insights-free-preview")).toHaveAttribute(
      "data-variant",
      "drills",
    )
    expect(screen.getByRole("heading", { name: "Drills" })).toBeInTheDocument()
    expect(screen.getByTestId("analytics-drills-example-stats")).toBeInTheDocument()
    expect(screen.getByText("EXAMPLE")).toBeInTheDocument()
    expect(screen.getByText("Drills Mean")).toBeInTheDocument()
    expect(screen.getByText("-8")).toBeInTheDocument()
    expect(screen.getByText("142")).toBeInTheDocument()
    expect(
      screen.getByTestId("analytics-drills-example-stats").querySelectorAll('img[src*="stat-lock-icon"]')
        .length,
    ).toBe(4)
    expect(screen.getByText("Start practicing to see your data")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Take the Diagnostic Test" })).toHaveAttribute(
      "href",
      "/intent",
    )
    expect(screen.queryByText("---")).not.toBeInTheDocument()
  })

  it("shows Link LSAC CTA and EXAMPLE drills stats for Premium LSAC-setup users", () => {
    renderPreview({ variant: "drills", mode: "lsac-setup", onLockedAction: () => undefined })

    expect(screen.getByTestId("analytics-insights-free-preview")).toHaveAttribute(
      "data-mode",
      "lsac-setup",
    )
    expect(screen.getByTestId("analytics-drills-example-stats")).toBeInTheDocument()
    expect(
      screen.getByTestId("analytics-drills-example-stats").querySelectorAll('img[src*="stat-lock-icon"]')
        .length,
    ).toBe(0)
    expect(screen.getByText("Link your LSAC account to see your data")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Link LSAC account" })).toHaveAttribute(
      "href",
      "/app/lsac-link-step",
    )
    expect(screen.queryByText("Start practicing to see your data")).not.toBeInTheDocument()
  })

  it("shows sections EXAMPLE stats with locks and practice CTAs for free users", () => {
    renderPreview({ variant: "sections", mode: "free", onLockedAction: () => undefined })

    expect(screen.getByTestId("analytics-insights-free-preview")).toHaveAttribute(
      "data-variant",
      "sections",
    )
    expect(screen.getByRole("heading", { name: "Section Insights" })).toBeInTheDocument()
    expect(screen.getByTestId("analytics-sections-example-stats")).toBeInTheDocument()
    expect(screen.getByText("EXAMPLE")).toBeInTheDocument()
    expect(screen.getByText("Logical Reasoning")).toBeInTheDocument()
    expect(screen.getByText("Reading Comprehension")).toBeInTheDocument()
    expect(screen.getByText("-4")).toBeInTheDocument()
    expect(screen.getByText("-6")).toBeInTheDocument()
    expect(screen.getByText("Peak Performance")).toBeInTheDocument()
    expect(screen.getByText("-3")).toBeInTheDocument()
    expect(screen.getByText("+1.4")).toBeInTheDocument()
    expect(
      screen.getByTestId("analytics-sections-example-stats").querySelectorAll('img[src*="stat-lock-icon"]')
        .length,
    ).toBe(4)
    expect(screen.getByText("Start practicing to see your data")).toBeInTheDocument()
    expect(screen.queryByText("---")).not.toBeInTheDocument()
  })

  it("shows preptests EXAMPLE stats with locks and practice CTAs for free users", () => {
    renderPreview({ variant: "preptests", mode: "free", onLockedAction: () => undefined })

    expect(screen.getByTestId("analytics-insights-free-preview")).toHaveAttribute(
      "data-variant",
      "preptests",
    )
    expect(screen.getByRole("heading", { name: "PrepTest Insights" })).toBeInTheDocument()
    expect(screen.getByTestId("analytics-preptests-example-stats")).toBeInTheDocument()
    expect(screen.getByText("EXAMPLE")).toBeInTheDocument()
    expect(screen.getByText("Peak Score")).toBeInTheDocument()
    expect(screen.getByText("164")).toBeInTheDocument()
    expect(screen.getByText("8 pts")).toBeInTheDocument()
    expect(screen.getByText("-2.5%")).toBeInTheDocument()
    expect(
      screen
        .getByTestId("analytics-preptests-example-stats")
        .querySelectorAll('img[src*="stat-lock-icon"]').length,
    ).toBe(4)
    expect(screen.getByText("Start practicing to see your data")).toBeInTheDocument()
    expect(screen.queryByText("---")).not.toBeInTheDocument()
  })
})
