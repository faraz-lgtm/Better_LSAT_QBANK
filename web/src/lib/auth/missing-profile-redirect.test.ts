import { describe, expect, it } from "vitest"

import { shouldRedirectAuthenticatedUserToOnboarding } from "./missing-profile-redirect"

describe("shouldRedirectAuthenticatedUserToOnboarding", () => {
  it("returns false while profile fetch is still in flight", () => {
    expect(shouldRedirectAuthenticatedUserToOnboarding(false, null)).toBe(false)
  })

  it("returns true when auth finished and profile is missing", () => {
    expect(shouldRedirectAuthenticatedUserToOnboarding(true, null)).toBe(true)
  })

  it("returns false when a completed profile exists", () => {
    expect(
      shouldRedirectAuthenticatedUserToOnboarding(true, {
        id: "u1",
        role: "student",
        first_name: "Ada",
        last_name: "Lovelace",
        phone: "+1 555 123 4567",
        is_first_time_login: false,
      }),
    ).toBe(false)
  })

  it("returns true when profile exists but first-time login is still set", () => {
    expect(
      shouldRedirectAuthenticatedUserToOnboarding(true, {
        id: "u1",
        role: "student",
        first_name: "Ada",
        last_name: "Lovelace",
        phone: "+1 555 123 4567",
        is_first_time_login: true,
      }),
    ).toBe(true)
  })

  it("returns true when first-login is cleared but phone is still missing", () => {
    expect(
      shouldRedirectAuthenticatedUserToOnboarding(true, {
        id: "u1",
        role: "student",
        first_name: "Ada",
        last_name: "Lovelace",
        phone: null,
        is_first_time_login: false,
      }),
    ).toBe(true)
  })

  it("does not send admins to student onboarding for missing phone", () => {
    expect(
      shouldRedirectAuthenticatedUserToOnboarding(true, {
        id: "admin-1",
        role: "admin",
        first_name: null,
        last_name: null,
        phone: null,
        is_first_time_login: false,
      }),
    ).toBe(false)
  })

  it("does not treat a stale logged-out check as ready for onboarding redirect", () => {
    // PublicOnly leaves profileChecked=true after a logged-out visit. On SIGNED_IN
    // the guard must set profileChecked=false until ensureProfile finishes — otherwise
    // (true, null) incorrectly flashes /onboarding for returning users.
    expect(shouldRedirectAuthenticatedUserToOnboarding(false, null)).toBe(false)
  })
})
