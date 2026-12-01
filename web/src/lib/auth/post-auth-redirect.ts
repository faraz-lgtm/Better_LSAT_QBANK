import type { UserEntitlement, UserProfile } from "@/lib/api/users"
import {
  ensureDiagnosticIntent,
  type DiagnosticFunnelState,
  readDiagnosticFunnelState,
} from "@/lib/auth/diagnostic-intent"
import { logRouteRedirect } from "@/lib/auth/log-route-redirect"
import { isOnboardingProfileComplete } from "@/lib/auth/onboarding-profile-complete"

export type PostAuthDestination =
  | "/app"
  | "/admin"
  | "/onboarding"
  | "/app/lsac-link"
  | "/app/lsac-link-step"
  | "/intent"
  | "/diagnostic/start"
  | "/app/diagnostic/results"

/**
 * Route students using diagnostic funnel progress when active.
 * First-time login always collects onboarding (name/phone) before funnel/diagnostic
 * or dashboard — including magic-link and Google signup with acquisition flags set.
 * Outside the funnel, payment stays soft-gated on the dashboard; subscribed but
 * not LawHub-eligible soft-lands on /app/lsac-link-step (navigation stays open).
 */
export function resolvePostAuthDestination(
  profile: UserProfile | null,
  entitlement: UserEntitlement | null,
  funnel: DiagnosticFunnelState = readDiagnosticFunnelState(),
): PostAuthDestination {
  const from = "post-auth"

  if (!profile) {
    logRouteRedirect(from, "/onboarding", "no profile")
    return "/onboarding"
  }
  if (profile.role === "admin" || profile.role === "super_admin") {
    logRouteRedirect(from, "/admin", "admin role", { role: profile.role })
    return "/admin"
  }

  // Collect name/phone before diagnostic funnel or dashboard (magic link / Google),
  // including direct /signup when first-login was cleared without a phone.
  if (profile.is_first_time_login || !isOnboardingProfileComplete(profile)) {
    logRouteRedirect(
      from,
      "/onboarding",
      profile.is_first_time_login ? "first-time login" : "incomplete onboarding profile",
    )
    return "/onboarding"
  }

  if (funnel.inAcquisitionFunnel) {
    ensureDiagnosticIntent()
    logRouteRedirect(from, "/diagnostic/start", "diagnostic acquisition funnel")
    return "/diagnostic/start"
  }

  // Prefer results when the exam is done (funnelActive may be cleared on submit).
  if (funnel.completedDiagnostic && funnel.funnelActive) {
    logRouteRedirect(from, "/app/diagnostic/results", "diagnostic funnel complete")
    return "/app/diagnostic/results"
  }

  if (funnel.pendingIntent) {
    ensureDiagnosticIntent()
    logRouteRedirect(from, "/diagnostic/start", "pending diagnostic intent")
    return "/diagnostic/start"
  }

  if (funnel.completedDiagnostic && entitlement?.accessState === "PAYMENT_REQUIRED") {
    logRouteRedirect(from, "/app/diagnostic/results", "completed diagnostic; payment required")
    return "/app/diagnostic/results"
  }

  if (entitlement?.hasActiveCore && !entitlement.isLsacEligible) {
    logRouteRedirect(from, "/app/lsac-link-step", "LawHub setup required", {
      hasActiveCore: entitlement.hasActiveCore,
      isLsacEligible: entitlement.isLsacEligible,
      accessState: entitlement.accessState,
    })
    return "/app/lsac-link-step"
  }

  if (entitlement) {
    logRouteRedirect(from, "/app", entitlement.accessState, {
      hasActiveCore: entitlement.hasActiveCore,
      isLsacEligible: entitlement.isLsacEligible,
    })
  } else {
    logRouteRedirect(from, "/app", "no entitlement payload; soft-gate in dashboard")
  }
  return "/app"
}

/** @deprecated Prefer resolvePostAuthDestination with getEntitlementState. */
export function getPostAuthDestination(profile: UserProfile | null): PostAuthDestination {
  return resolvePostAuthDestination(profile, null)
}
