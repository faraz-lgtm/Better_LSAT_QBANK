import { describe, expect, it } from "vitest"

import { isOnboardingProfileComplete } from "./onboarding-profile-complete"

describe("isOnboardingProfileComplete", () => {
  it("returns false for missing profile", () => {
    expect(isOnboardingProfileComplete(null)).toBe(false)
    expect(isOnboardingProfileComplete(undefined)).toBe(false)
  })

  it("returns true for admin roles without student phone", () => {
    expect(
      isOnboardingProfileComplete({
        role: "admin",
        first_name: null,
        last_name: null,
        phone: null,
      }),
    ).toBe(true)
  })

  it("requires both name parts and a valid phone for students", () => {
    expect(
      isOnboardingProfileComplete({
        role: "student",
        first_name: "Ada",
        last_name: "Lovelace",
        phone: null,
      }),
    ).toBe(false)
    expect(
      isOnboardingProfileComplete({
        role: "student",
        first_name: "Ada",
        last_name: "Lovelace",
        phone: "123",
      }),
    ).toBe(false)
    expect(
      isOnboardingProfileComplete({
        role: "student",
        first_name: "Ada",
        last_name: "Lovelace",
        phone: "+1 555 123 4567",
      }),
    ).toBe(true)
  })
})
