import { profileHasLawHubName } from "@/lib/lawhub-identity"

/**
 * Student onboarding is complete only when we have a LawHub-ready name and a
 * real phone. Prefer this over `is_first_time_login` alone — production rows
 * often clear that flag (or gain study prefs) while phone is still null.
 */
export function isOnboardingProfileComplete(
  profile:
    | {
        role?: string | null
        first_name?: string | null
        last_name?: string | null
        full_name?: string | null
        phone?: string | null
      }
    | null
    | undefined,
): boolean {
  if (!profile) return false
  if (profile.role === "admin" || profile.role === "super_admin") return true
  if (!profileHasLawHubName(profile)) return false
  const phone = profile.phone?.trim() ?? ""
  if (!phone) return false
  if (/[A-Za-z]/.test(phone)) return false
  if (phone.replace(/\D/g, "").length < 7) return false
  return true
}
