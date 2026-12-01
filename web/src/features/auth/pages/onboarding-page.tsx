import { useEffect, useMemo, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { StudentPageLoader } from "@/features/student/components/student-page-loader"
import { AuthCard } from "@/features/auth/components/auth-card"
import { AuthLayout } from "@/features/auth/components/auth-layout"
import { ONBOARDING_RECOMMENDED_LSAT_DATE } from "@/features/auth/onboarding/onboarding-lsat-date-options"
import { OnboardingWelcomeStep } from "@/features/auth/onboarding/onboarding-welcome-step"
import { readGuestDiagnosticResult } from "@/features/guest/diagnostic/guest-diagnostic-result-storage"
import { isGuestDiagnosticIntentId } from "@/features/guest/diagnostic/guest-diagnostic-test-config"
import { diagnosticAttemptHref } from "@/features/student/diagnostic/diagnostic-results-routes"
import {
  appendCheckoutSuccessQuery,
  useTrackCheckoutPurchase,
} from "@/lib/analytics/track-checkout-purchase"
import { AnalyticsEvent, captureEvent } from "@/lib/analytics/posthog"
import { syncDiagnosticMailerliteIfAuthenticated } from "@/lib/analytics/sync-diagnostic-mailerlite"
import { createAuthApi } from "@/lib/api/auth"
import { createUsersApi } from "@/lib/api/users"
import { getAppStore } from "@/app/store-ref"
import { setProfile } from "@/features/student-session/studentSessionSlice"
import { fetchPostAuthDestination } from "@/lib/auth/fetch-post-auth-destination"
import {
  ensureDiagnosticIntent,
  hasCompletedDiagnostic,
  hasPendingDiagnosticIntent,
  isDiagnosticFunnelActive,
  isInDiagnosticAcquisitionFunnel,
  readDiagnosticIntent,
} from "@/lib/auth/diagnostic-intent"
import { isOnboardingProfileComplete } from "@/lib/auth/onboarding-profile-complete"
import { resolvePendingCheckoutDestination } from "@/lib/auth/pending-checkout-plan"
import { userNeedsPasswordSetup } from "@/lib/auth/password-setup"
import {
  getAccountNameTypingError,
  getAccountPhoneTypingError,
  validateAccountNameParts,
  validateAccountPhone,
} from "@/lib/account/profile-field-validation"
import { splitFullName } from "@/lib/lawhub-identity"
import { getSupabaseBrowserClient } from "@/lib/supabase/client"
import { formatSupabaseCallError } from "@/lib/supabase/format-call-error"

function hydrateSessionProfile(profile: Parameters<typeof setProfile>[0]) {
  getAppStore().dispatch(setProfile(profile))
}

type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13

const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]

function OnboardingPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  useTrackCheckoutPurchase()
  const [step, setStep] = useState<Step>(1)
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [phone, setPhone] = useState("")
  const [plannedLsatDate, setPlannedLsatDate] = useState(ONBOARDING_RECOMMENDED_LSAT_DATE)
  const [studyDays, setStudyDays] = useState<string[]>(days.slice(0, 5))
  const [studyHours, setStudyHours] = useState("1-2 hours/day")
  const [wantsLessons, setWantsLessons] = useState<"no" | "yes">("no")
  const [goalScore, setGoalScore] = useState("180")
  const [lawSchoolCycle, setLawSchoolCycle] = useState("")
  const [startingScore, setStartingScore] = useState("I haven't taken an LSAT yet")
  const [predictedScore, setPredictedScore] = useState(25)
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [requiresPassword, setRequiresPassword] = useState(false)
  const [passwordUpdated, setPasswordUpdated] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const authApi = useMemo(() => {
    try {
      return createAuthApi(getSupabaseBrowserClient())
    } catch {
      return null
    }
  }, [])

  const usersApi = useMemo(() => {
    try {
      return createUsersApi(getSupabaseBrowserClient())
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    let alive = true
    async function load() {
      if (!authApi || !usersApi) {
        if (alive) {
          setError("Supabase env is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.")
          setIsLoading(false)
        }
        return
      }
      try {
        const [user, session, profile] = await Promise.all([
          authApi.getCurrentUser(),
          authApi.getSession(),
          usersApi.getMyProfile(),
        ])
        if (!alive) return
        if (!user) return navigate("/login", { replace: true })
        if (profile) hydrateSessionProfile(profile)
        if (hasCompletedDiagnostic()) {
          void syncDiagnosticMailerliteIfAuthenticated(getSupabaseBrowserClient())
        }
        const needsPassword = userNeedsPasswordSetup(user, session)
        // Leave onboarding only when name + phone are present. Study prefs or a
        // cleared first-login flag alone must not skip welcome (direct /signup
        // was landing on /app with phone still null).
        if (profile && isOnboardingProfileComplete(profile)) {
          if (profile.is_first_time_login) {
            const completed = await usersApi.completeFirstLogin()
            if (!alive) return
            hydrateSessionProfile(completed)
          }
          const destination = resolvePendingCheckoutDestination(
            await fetchPostAuthDestination(usersApi),
          )
          navigate(appendCheckoutSuccessQuery(destination, searchParams), { replace: true })
          return
        }
        setRequiresPassword(needsPassword)
        if (profile?.phone) setPhone(profile.phone.trim())
        if (profile?.first_name || profile?.last_name) {
          setFirstName(profile.first_name?.trim() ?? "")
          setLastName(profile.last_name?.trim() ?? "")
        } else if (profile?.full_name) {
          const names = splitFullName(profile.full_name)
          setFirstName(names.firstName)
          setLastName(names.lastName)
        } else {
          const meta = user.user_metadata as Record<string, unknown> | undefined
          const metaFull =
            (typeof meta?.full_name === "string" && meta.full_name) ||
            (typeof meta?.name === "string" && meta.name) ||
            ""
          const metaGiven = typeof meta?.given_name === "string" ? meta.given_name : ""
          const metaFamily = typeof meta?.family_name === "string" ? meta.family_name : ""
          if (metaGiven || metaFamily) {
            setFirstName(metaGiven.trim())
            setLastName(metaFamily.trim())
          } else if (metaFull) {
            const names = splitFullName(metaFull)
            setFirstName(names.firstName)
            setLastName(names.lastName)
          }
        }
      } catch (e) {
        if (!alive) return
        setError(e instanceof Error ? formatSupabaseCallError(e) : "Unable to load onboarding details.")
      } finally {
        if (alive) setIsLoading(false)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [authApi, navigate, searchParams, usersApi])

  function validateStep1(): boolean {
    const nameError = validateAccountNameParts(firstName, lastName)
    if (nameError) return setError(nameError), false
    const phoneError = validateAccountPhone(phone)
    if (phoneError) return setError(phoneError), false
    if (!plannedLsatDate) return setError("Please select when you plan to take the LSAT."), false
    if (requiresPassword) {
      if (password.length < 8) return setError("Password must be at least 8 characters."), false
      if (password !== confirmPassword) return setError("Password and confirm password do not match."), false
    }
    setError(null)
    return true
  }

  /**
   * Persist welcome identity. Production `users-save-onboarding` historically
   * ignored `phone`; fall back to account-profile update so gates that require
   * phone cannot bounce the user back to this page in a loop.
   */
  async function persistWelcomeProfile(
    users: NonNullable<typeof usersApi>,
    options?: { includeStudyPrefs?: boolean },
  ) {
    const saved = await users.saveOnboarding({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      phone: phone.trim(),
      plannedLsatDate: plannedLsatDate || null,
      plannedLsatWindow: null,
      ...(options?.includeStudyPrefs
        ? {
            lawSchoolCycle: lawSchoolCycle.trim() || null,
            goalScore,
            startingScore,
            studyDays,
            studyHoursLabel: studyHours,
            wantsLessons: wantsLessons === "yes",
          }
        : {}),
    })
    let profile = saved.profile
    if (!isOnboardingProfileComplete(profile)) {
      profile = await users.updateAccountPhone(phone.trim())
    }
    if (!isOnboardingProfileComplete(profile)) {
      throw new Error("Phone is required to finish onboarding.")
    }
    hydrateSessionProfile(profile)
    return { ...saved, profile }
  }

  async function completeOnboarding(options?: { startDiagnostic?: boolean }) {
    if (!authApi || !usersApi) {
      setError("Supabase env is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.")
      return
    }
    if (!validateStep1()) return
    setIsSubmitting(true)
    setError(null)
    try {
      if (requiresPassword && !passwordUpdated) {
        await authApi.updatePassword(password)
        setPasswordUpdated(true)
      }
      await persistWelcomeProfile(usersApi, { includeStudyPrefs: true })
      const completed = await usersApi.completeFirstLogin()
      hydrateSessionProfile(completed)
      captureEvent(AnalyticsEvent.onboardingCompleted)
      if (options?.startDiagnostic) {
        const intent = ensureDiagnosticIntent()
        navigate(`/diagnostic/start?intent=${intent}`, { replace: true })
        return
      }
      const destination = resolvePendingCheckoutDestination(
        await fetchPostAuthDestination(usersApi),
      )
      if (destination === "/diagnostic/start") {
        const intent = ensureDiagnosticIntent()
        navigate(`/diagnostic/start?intent=${intent}`, { replace: true })
        return
      }
      navigate(destination, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? formatSupabaseCallError(e) : "Unable to complete onboarding.")
    } finally {
      setIsSubmitting(false)
    }
  }

  function isDiagnosticFunnelOnboarding() {
    const storedIntent = readDiagnosticIntent()
    return (
      isGuestDiagnosticIntentId(storedIntent) ||
      isDiagnosticFunnelActive() ||
      isInDiagnosticAcquisitionFunnel() ||
      hasPendingDiagnosticIntent()
    )
  }

  async function handleWelcomeContinue() {
    if (!validateStep1()) return

    // Recovery: exam already finished but user bounced back to welcome.
    if (!isDiagnosticFunnelOnboarding() && hasCompletedDiagnostic()) {
      if (!authApi || !usersApi) {
        setError("Supabase env is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.")
        return
      }
      setIsSubmitting(true)
      setError(null)
      try {
        if (requiresPassword && !passwordUpdated) {
          await authApi.updatePassword(password)
          setPasswordUpdated(true)
        }
        await persistWelcomeProfile(usersApi)
        const completed = await usersApi.completeFirstLogin()
        hydrateSessionProfile(completed)
        const result = readGuestDiagnosticResult()
        navigate(
          result
            ? diagnosticAttemptHref(result.intentId, result.id)
            : resolvePendingCheckoutDestination(await fetchPostAuthDestination(usersApi)),
          { replace: true },
        )
      } catch (e) {
        setError(e instanceof Error ? formatSupabaseCallError(e) : "Unable to continue to diagnostic.")
      } finally {
        setIsSubmitting(false)
      }
      return
    }

    // Persist name/phone on welcome so a refresh (or prod save-onboarding that
    // drops phone) cannot leave the account stuck in an onboarding redirect loop.
    if (!authApi || !usersApi) {
      setError("Supabase env is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.")
      return
    }
    setIsSubmitting(true)
    setError(null)
    try {
      if (requiresPassword && !passwordUpdated) {
        await authApi.updatePassword(password)
        setPasswordUpdated(true)
      }
      await persistWelcomeProfile(usersApi)
      // Diagnostic + Google/email signup: walk preference steps (study plan, goal/starting score)
      // before the exam — do not jump straight to /diagnostic/start after the welcome card.
      next()
    } catch (e) {
      setError(
        e instanceof Error
          ? formatSupabaseCallError(e)
          : requiresPassword
            ? "Unable to set password."
            : "Unable to save your profile.",
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  function next() {
    if (step === 1 && !validateStep1()) return
    if (step === 7) {
      // Funnel users skip the legacy in-wizard diagnostic mock (steps 8–13) and take the real exam.
      if (isDiagnosticFunnelOnboarding()) {
        void completeOnboarding()
        return
      }
      if (startingScore === "I haven't taken an LSAT yet") return setStep(8)
      void completeOnboarding()
      return
    }
    if (step === 11) {
      void completeOnboarding()
      return
    }
    if (step === 13) return setStep(12)
    if (step < 13) setStep((step + 1) as Step)
  }

  function back() {
    if (step > 1) setStep((step - 1) as Step)
  }

  function title() {
    if (step === 2) return "What days do you want to study?"
    if (step === 3 || step === 4) return "How many hours per day will you study?"
    if (step === 5) return "Do you want lessons in your plan?"
    if (step === 6) return "What's your goal score?"
    if (step === 7) return "What's your starting score?"
    if (step === 8 || step === 9) return "So you're a first-timer!"
    if (step === 10) return "Submit Section"
    if (step === 11) return "All finished"
    if (step === 12) return "Time's Up!"
    return "Test"
  }

  if (step === 1) {
    return (
      <OnboardingWelcomeStep
        firstName={firstName}
        onFirstNameChange={(value) => {
          setFirstName(value)
          setError(null)
        }}
        lastName={lastName}
        onLastNameChange={(value) => {
          setLastName(value)
          setError(null)
        }}
        phone={phone}
        onPhoneChange={(value) => {
          setPhone(value)
          setError(null)
        }}
        password={password}
        onPasswordChange={(value) => {
          setPassword(value)
          setError(null)
        }}
        confirmPassword={confirmPassword}
        onConfirmPasswordChange={(value) => {
          setConfirmPassword(value)
          setError(null)
        }}
        plannedLsatDate={plannedLsatDate}
        onPlannedLsatDateChange={(value) => {
          setPlannedLsatDate(value)
          setError(null)
        }}
        requiresPassword={requiresPassword}
        isLoading={isLoading}
        isSubmitting={isSubmitting}
        nameError={getAccountNameTypingError(firstName, lastName)}
        phoneError={getAccountPhoneTypingError(phone)}
        error={error}
        onContinue={() => void handleWelcomeContinue()}
      />
    )
  }

  return (
    <AuthLayout ctaLabel="Log In" ctaHref="/login" headerVariant="app">
      <AuthCard className="mx-auto w-full max-w-[600px]">
        <div className="figma-gap-24 flex flex-col">
          <h1 className="figma-track-md text-center">{title()}</h1>
          {isLoading ? (
            <StudentPageLoader centered label="Loading…" />
          ) : (
            <>
              {step === 2 && (
                <div className="flex flex-col gap-2 rounded-2xl border border-[#dfe1e7] bg-[#f2f7ff] p-4">
                  {days.map((d) => (
                    <label key={d} className="inline-flex items-center gap-2 text-[#0d47a1]">
                      <input
                        type="checkbox"
                        checked={studyDays.includes(d)}
                        onChange={() =>
                          setStudyDays((curr) => curr.includes(d) ? curr.filter((x) => x !== d) : [...curr, d])
                        }
                      />
                      <span className="capitalize">{d}</span>
                    </label>
                  ))}
                </div>
              )}
              {step === 3 && (
                <>
                  <p className="text-sm text-[#082c6b]">Typical students dedicate 1 to 4 hours/day for 3 to 6 months.</p>
                  <Select value={studyHours} onChange={(e) => setStudyHours(e.target.value)} options={[
                    { label: "1-2 hours/day", value: "1-2 hours/day" },
                    { label: "3-4 hours/day", value: "3-4 hours/day" },
                    { label: "5-6 hours/day", value: "5-6 hours/day" },
                  ]} className="ds-input" />
                  <Button type="button" variant="ghost" className="text-[#0d47a1]" onClick={() => setStep(4)}>How much should I study</Button>
                </>
              )}
              {step === 4 && (
                <p className="text-sm text-[#666d80]">1 hour/day: ~6 months. 4 hours/day: ~3-4 months. 6 hours/day: ~2-3 months.</p>
              )}
              {step === 5 && (
                <>
                  <label className="inline-flex items-start gap-2"><input type="radio" checked={wantsLessons === "no"} onChange={() => setWantsLessons("no")} /><span><strong>No, just practice.</strong> Skip lessons and learn by doing.</span></label>
                  <label className="inline-flex items-start gap-2"><input type="radio" checked={wantsLessons === "yes"} onChange={() => setWantsLessons("yes")} /><span><strong>Yes, include lessons.</strong> Build foundation first.</span></label>
                </>
              )}
              {step === 6 && (
                <>
                  <Select value={goalScore} onChange={(e) => setGoalScore(e.target.value)} options={Array.from({ length: 61 }).map((_, i) => ({ label: String(120 + i), value: String(120 + i) }))} className="ds-input" />
                  <Input
                    value={lawSchoolCycle}
                    onChange={(e) => setLawSchoolCycle(e.target.value)}
                    placeholder="Law school admission cycle (e.g. 2027)"
                  />
                </>
              )}
              {step === 7 && (
                <Select value={startingScore} onChange={(e) => setStartingScore(e.target.value)} options={[
                  { label: "I haven't taken an LSAT yet", value: "I haven't taken an LSAT yet" },
                  ...Array.from({ length: 61 }).map((_, i) => ({ label: String(120 + i), value: String(120 + i) })),
                ]} className="ds-input" />
              )}
              {step === 8 && (
                <>
                  <p className="text-sm text-[#082c6b]">Take a diagnostic LR section to personalize your study plan. About 35 minutes.</p>
                  <Button
                    type="button"
                    className="ds-btn w-full"
                    disabled={isSubmitting}
                    onClick={() => void completeOnboarding({ startDiagnostic: true })}
                  >
                    {isSubmitting ? "Starting…" : "Start Diagnostic"}
                  </Button>
                  <Button type="button" variant="outline" className="w-full rounded-2xl" onClick={() => setStep(9)} disabled={isSubmitting}>Skip</Button>
                </>
              )}
              {step === 9 && (
                <p className="text-center text-sm text-[#082c6b]">Are you sure you want to skip the diagnostic?</p>
              )}
              {step === 13 && (
                <div className="rounded-2xl border border-[#dfe1e7] bg-[#f6f8fa] p-4 text-sm text-[#082c6b]">Diagnostic test screen preview</div>
              )}
              {step === 12 && (
                <>
                  <p className="text-center text-sm text-[#082c6b]">How do you think you scored?</p>
                  <p className="text-center text-3xl font-semibold text-[#082c6b]">-{predictedScore}</p>
                  <input type="range" min={0} max={40} value={predictedScore} onChange={(e) => setPredictedScore(Number(e.target.value))} className="w-full accent-[#0d47a1]" />
                </>
              )}
              {step === 10 && <p className="text-center text-sm text-[#082c6b]">Are you sure you want to submit this section?</p>}
              {step === 11 && (
                <>
                  <p className="text-center text-sm text-[#666d80]">YOUR SCORE</p>
                  <p className="text-center text-3xl font-semibold text-[#082c6b]">-{predictedScore}</p>
                </>
              )}

              {error && <p className="text-center text-sm text-[#df1c41]">{error}</p>}

              {step !== 8 && (
                <div className="flex w-full gap-3">
                  {step > 1 && step !== 11 && (
                    <Button type="button" variant="outline" className="flex-1 rounded-2xl" onClick={back} disabled={isSubmitting}>Back</Button>
                  )}
                  {step === 9 ? (
                    <>
                      <Button type="button" variant="outline" className="flex-1 rounded-2xl" onClick={() => setStep(8)}>Cancel</Button>
                      <Button type="button" className="ds-btn flex-1" onClick={() => void completeOnboarding()} disabled={isSubmitting}>Skip</Button>
                    </>
                  ) : (
                    <Button type="button" className="ds-btn flex-1" onClick={next} disabled={isSubmitting}>
                      {isSubmitting ? "Completing..." : "Continue"}
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </AuthCard>
    </AuthLayout>
  )
}

export { OnboardingPage }
