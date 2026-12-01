import { isOnboardingProfileComplete } from "@/lib/auth/onboarding-profile-complete"

type OnboardingGateProfile = {
  role?: string | null
  is_first_time_login?: boolean
  first_name?: string | null
  last_name?: string | null
  full_name?: string | null
  phone?: string | null
}

/**
 * Authenticated students without an app `profiles` row (common right after Google
 * OAuth), still marked first-time login, or missing name/phone must finish
 * onboarding before student routes like `/app` or `/diagnostic/start`.
 */
export function shouldRedirectAuthenticatedUserToOnboarding(
  authChecked: boolean,
  profile: OnboardingGateProfile | null | unknown,
): boolean {
  if (!authChecked) return false
  if (profile == null) return true
  if (typeof profile !== "object") return false

  const row = profile as OnboardingGateProfile
  if (row.role === "admin" || row.role === "super_admin") return false
  if (row.is_first_time_login === true) return true
  return !isOnboardingProfileComplete(row)
}
