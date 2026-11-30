import { describe, expect, it } from "vitest"

import {
  formatSessionDurationLabel,
  formatSessionWhenLine,
  formatStartsInLabel,
} from "@/features/dashboard/lib/free-plan-session-slot-format"

describe("free-plan-session-slot-format", () => {
  it("formats duration from starts/ends", () => {
    expect(
      formatSessionDurationLabel("2026-12-02T10:00:00.000Z", "2026-12-02T10:45:00.000Z"),
    ).toBe("45 min")
  })

  it("formats relative start labels", () => {
    const now = new Date("2026-11-30T12:00:00.000Z")
    expect(formatStartsInLabel("2026-12-02T12:00:00.000Z", now)).toBe("Starts in 2 days")
    expect(formatStartsInLabel("2026-11-30T15:00:00.000Z", now)).toBe("Starts in 3 hours")
    expect(formatStartsInLabel("2026-11-30T12:20:00.000Z", now)).toBe("Starts in 20 min")
    expect(formatStartsInLabel("2026-11-30T11:00:00.000Z", now)).toBe("Starting now")
  })

  it("formats a when line with timezone abbreviation", () => {
    const label = formatSessionWhenLine(
      "2026-12-02T10:30:00.000Z",
      "2026-12-02T11:15:00.000Z",
      "Asia/Kolkata",
    )
    expect(label).toMatch(/Wed,\s*2\s*Dec/)
    expect(label).toMatch(/4:00/)
    expect(label).toMatch(/4:45/)
    expect(label).toMatch(/IST|GMT\+5:30|UTC\+5:30/)
  })
})
