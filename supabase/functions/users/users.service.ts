import {
  createLawHubClient,
  type LawHubClient,
} from '../_shared/lawhub-client.ts'
import {
  buildLsacConfirmEmailUrl,
  resolveLsacConfirmEmailBaseUrl,
} from '../_shared/lsac-confirm-email-url.ts'
import { shouldRequireLsacLinkWall } from '../_shared/lsac-link-wall.ts'
import { parseLawHubEnv } from '../_shared/lawhub-env.ts'
import {
  assertLawHubEmailAllowed,
  isLawHubIdentityError,
  joinLawHubFullName,
  requireLawHubNameParts,
} from '../_shared/lawhub-student-identity.ts'
import { capturePostHogEvent } from '../_shared/posthog.ts'
import { sendMetaCompleteRegistration } from '../_shared/meta-capi.ts'
import {
  readSignupLocationFromAttribution,
  type SignupLocation,
} from '../_shared/signup-geo.ts'
import {
  formatSignupIntent,
  formatSignupLandingPage,
  formatSignupUtms,
  notifySlackSignup,
} from '../_shared/slack-signup.ts'
import { parseStripeEnv } from '../_shared/stripe-env.ts'
import type { LsacStudentPayload } from './users.mapper.ts'
import type { SignupAttribution } from './users.repository.ts'
import {
  mapLawHubStudentRecordToProfileUpsert,
  mapLsacStudentToProfileUpsert,
  mapOfficialScoreRow,
  mapStudyPreferencesRow,
  parseLsatScoreValue,
  type OfficialLsatScoreDto,
  type StudentStudyPreferencesDto,
} from './users.mapper.ts'
import type { LawHubInviteStatus, ProfileRow, UsersRepository } from './users.repository.ts'

export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AuthorizationError'
  }
}

/** Account display names must not include digits (e.g. "Assad1212"). */
export function assertAccountNamePartsHaveNoDigits(firstName: string, lastName: string): void {
  if (/\d/.test(firstName) || /\d/.test(lastName)) {
    throw new Error('Name cannot include numbers')
  }
}

/**
 * Trims phone input; empty becomes null. Rejects letters and non-phone characters.
 * Allows digits plus common formatting: spaces, +, (), ., -
 */
export function normalizeAccountPhone(phone: string): string | null {
  const trimmed = phone.trim()
  if (!trimmed) return null
  if (/[A-Za-z]/.test(trimmed)) {
    throw new Error('Phone number cannot include letters')
  }
  if (!/^[\d\s()+.\-]+$/.test(trimmed)) {
    throw new Error('Enter a valid phone number')
  }
  const digitCount = trimmed.replace(/\D/g, '').length
  if (digitCount < 7) {
    throw new Error('Enter a valid phone number')
  }
  return trimmed
}

/** Ensures avatar URLs point at this user's folder in the public `avatars` bucket. */
export function assertOwnedAvatarUrl(userId: string, avatarUrl: string): string {
  const trimmed = avatarUrl.trim()
  if (!trimmed) throw new Error('Avatar URL is required')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Invalid avatar URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Invalid avatar URL')
  }
  const marker = `/storage/v1/object/public/avatars/${userId}/`
  if (!parsed.pathname.includes(marker)) {
    throw new Error('Avatar must be uploaded to your profile storage folder')
  }
  return trimmed
}

export type UsersServiceDeps = {
  repository: UsersRepository
  fetchImpl?: typeof fetch
  /** Omit to build from `Deno.env`; pass a mock in tests. */
  lawHub?: LawHubClient | null
  /** Injected in tests; defaults to shared Slack webhook helper. */
  notifySlackSignup?: typeof notifySlackSignup
}

export type AccessState = 'AUTH_REQUIRED' | 'PAYMENT_REQUIRED' | 'LSAC_REQUIRED' | 'FULL_ACCESS'

export type UserEntitlementState = {
  isAuthenticated: boolean
  isLsacLinked: boolean
  isLsacEligible: boolean
  hasActiveCore: boolean
  accessState: AccessState
}

export type LawHubCheckoutInviteContext = {
  userId: string
  email: string | null
  includeLawHub: boolean
  customerName?: string | null
}

export type LawHubCheckoutInviteResult = {
  invited: boolean
  reason?: 'already_linked' | 'no_email' | 'no_name' | 'lawhub_not_configured' | 'invite_failed'
}

export type TrackSignupConversionInput = {
  userId: string
  email?: string | null
  /** Cookie attribution from the callback browser (same-browser path). */
  attribution?: SignupAttribution | null
  /** Auth user_metadata.attribution (cross-browser magic-link path). */
  userMetadataAttribution?: SignupAttribution | null
  /** Checkout intent from callback body (localStorage). */
  checkoutPlan?: string | null
  /** Auth user_metadata.checkout_plan (stamped at magic-link / OAuth). */
  userMetadataCheckoutPlan?: string | null
  /** Prefer auth.users.created_at when JWT omits it. */
  authCreatedAt?: string | null
  eventSourceUrl?: string | null
  clientUserAgent?: string | null
  clientIpAddress?: string | null
  /** Resolved geo from edge headers / IP lookup. */
  signupLocation?: SignupLocation | null
  provider?: string | null
}

const CHECKOUT_PLAN_IDS = new Set(['free', 'monthly', 'three_month', 'six_month', 'yearly'])

/** Body plan wins over metadata; invalid/missing → free. */
export function resolveSignupCheckoutPlan(
  bodyPlan: string | null | undefined,
  metadataPlan: string | null | undefined,
): string {
  for (const candidate of [bodyPlan, metadataPlan]) {
    if (typeof candidate !== 'string') continue
    const trimmed = candidate.trim().toLowerCase()
    if (CHECKOUT_PLAN_IDS.has(trimmed)) return trimmed
  }
  return 'free'
}

export type TrackSignupConversionResult = {
  tracked: boolean
  alreadyTracked?: boolean
  ineligible?: boolean
  eventId: string
  email: string | null
  attribution: SignupAttribution | null
}

const SIGNUP_CONVERSION_WINDOW_MS = 2 * 60 * 1000

function isAuthCallbackLandingPage(url: unknown): boolean {
  if (typeof url !== 'string' || !url.trim()) return false
  try {
    const path = new URL(url.trim()).pathname
    return path === '/auth/callback' || path.startsWith('/auth/callback/')
  } catch {
    return url.includes('/auth/callback')
  }
}

/**
 * Merge cookie + auth metadata attribution.
 * Cookie wins on overlapping keys (same-browser OAuth), except auth-callback
 * landing pages which must not overwrite first-touch metadata (cross-browser magic link).
 */
export function mergeSignupAttribution(
  cookieAttr: SignupAttribution | null | undefined,
  metadataAttr: SignupAttribution | null | undefined,
): SignupAttribution | null {
  const meta =
    typeof metadataAttr === 'object' && metadataAttr ? { ...metadataAttr } : {}
  const cookie =
    typeof cookieAttr === 'object' && cookieAttr ? { ...cookieAttr } : {}

  if (isAuthCallbackLandingPage(cookie.landing_page)) {
    delete cookie.landing_page
  }

  const merged: SignupAttribution = { ...meta, ...cookie }

  const metaLanding =
    typeof meta.landing_page === 'string' ? meta.landing_page.trim() : ''
  if (metaLanding && isAuthCallbackLandingPage(merged.landing_page)) {
    merged.landing_page = metaLanding
  }

  return Object.keys(merged).length > 0 ? merged : null
}

export function isSignupConversionEligible(input: {
  authCreatedAt: string | null | undefined
  isFirstTimeLogin: boolean | null | undefined
  nowMs?: number
}): boolean {
  const now = input.nowMs ?? Date.now()
  if (input.authCreatedAt) {
    const createdMs = Date.parse(input.authCreatedAt)
    if (Number.isFinite(createdMs) && now - createdMs <= SIGNUP_CONVERSION_WINDOW_MS) {
      return true
    }
  }
  return input.isFirstTimeLogin === true || input.isFirstTimeLogin == null
}

function resolveLawHub(
  deps: UsersServiceDeps,
): LawHubClient | null {
  if (deps.lawHub !== undefined) return deps.lawHub
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch
  const env = parseLawHubEnv(Deno.env.toObject())
  if (!env) return null
  return createLawHubClient({ getEnv: () => env, fetchImpl })
}

/** Orchestrates profiles + LawHub Provider API (LSAC). */
export function createUsersService(deps: UsersServiceDeps) {
  const lawHub = resolveLawHub(deps)
  const skipLawHubCalls = Deno.env.get('LSAC_SKIP_CALLS') === 'true'
  const placeholderCoachingId = (userId: string) => `pending-${userId}`

  function requireLawHub(): LawHubClient {
    if (!lawHub) {
      throw new Error(
        'LawHub is not configured: set LAWHUB_SANDBOX (or LSAC_BASE_URL), LSAC_VENDOR_ID, LSAC_CLIENT_ID, LSAC_CLIENT_SECRET',
      )
    }
    return lawHub
  }

  async function recordLawHubInviteOutcome(
    userId: string,
    status: LawHubInviteStatus,
    error?: string | null,
  ): Promise<void> {
    await deps.repository.setLawHubInviteOutcome(userId, { status, error })
  }

  async function syncRecordFromLawHub(
    userId: string,
    record: Record<string, unknown>,
  ) {
    const row = mapLawHubStudentRecordToProfileUpsert(userId, record)
    const profile = await deps.repository.upsertProfile(row)
    await persistSnapshot(userId, record)
    return profile
  }

  async function persistSnapshot(
    userId: string,
    record: Record<string, unknown>,
  ): Promise<void> {
    const coachingId =
      typeof record.studentCoachingId === 'string'
        ? record.studentCoachingId.trim()
        : ''
    if (!coachingId) return
    await deps.repository.insertStudentSnapshot({
      userId,
      studentCoachingId: coachingId,
      rawPayload: record,
    })
  }

  async function resolveHasActiveCore(userId: string, _profile: ProfileRow | null): Promise<boolean> {
    const stripeConfigured = parseStripeEnv(Deno.env.toObject()) !== null
    if (!stripeConfigured) return true
    return await deps.repository.hasActiveSubscription(userId)
  }

  async function requireActiveSubscription(userId: string): Promise<void> {
    const stripeConfigured = parseStripeEnv(Deno.env.toObject()) !== null
    if (!stripeConfigured) return
    const hasSubscription = await deps.repository.hasActiveSubscription(userId)
    if (!hasSubscription) {
      throw new Error('Active subscription required before linking LawHub')
    }
  }

  /** @deprecated Use requireActiveSubscription */
  async function requireVendorSubscription(userId: string): Promise<void> {
    await requireActiveSubscription(userId)
  }

  function isLawHubRecordLinked(record: Record<string, unknown>): boolean {
    return record.linked === true
  }

  async function linkLawHubWithFlags(
    userId: string,
    sessionEmail: string,
    input: { firstName: string; lastName: string },
    flags: { isPrepPlusRequired: boolean; isPrepPlusIncludedFromVendor: boolean },
  ) {
    const email = assertLawHubEmailAllowed(sessionEmail)
    const nameParts = requireLawHubNameParts(input)
    if (skipLawHubCalls) {
      return await deps.repository.upsertProfile({
        id: userId,
        email,
        full_name: joinLawHubFullName(nameParts.firstName, nameParts.lastName),
        first_name: nameParts.firstName,
        last_name: nameParts.lastName,
        student_coaching_id: placeholderCoachingId(userId),
      })
    }

    const rows = await requireLawHub().findStudentsByEmail(email)
    if (rows.length > 0) {
      const first = rows[0] as Record<string, unknown>
      if (isLawHubRecordLinked(first)) {
        return await syncRecordFromLawHub(userId, first)
      }
      // Unlinked existing student: POST /students renews coaching and re-sends invite email.
    }

    const invited = await requireLawHub().addOrInviteStudent({
      emailAddress: email,
      firstName: nameParts.firstName,
      lastName: nameParts.lastName,
      isPrepPlusRequired: flags.isPrepPlusRequired,
      isPrepPlusIncludedFromVendor: flags.isPrepPlusIncludedFromVendor,
    })
    return await syncRecordFromLawHub(userId, invited as Record<string, unknown>)
  }

  return {
    async getEntitlementState(userId: string): Promise<UserEntitlementState> {
      const profile = await deps.repository.getProfileById(userId)
      const isLsacLinked = Boolean(profile?.student_coaching_id?.trim())
      const snapshot = await deps.repository.getLatestStudentSnapshotByUserId(userId)

      const linkedInSnapshot = snapshot?.linked === true
      const isLsacEligible = isLsacLinked && linkedInSnapshot
      const hasActiveCore = await resolveHasActiveCore(userId, profile)

      let accessState: AccessState
      if (!hasActiveCore) {
        accessState = 'PAYMENT_REQUIRED'
      } else if (!isLsacEligible && shouldRequireLsacLinkWall()) {
        accessState = 'LSAC_REQUIRED'
      } else {
        accessState = 'FULL_ACCESS'
      }

      return {
        isAuthenticated: true,
        isLsacLinked,
        isLsacEligible,
        hasActiveCore,
        accessState,
      }
    },

    isLawHubConfigured(): boolean {
      return skipLawHubCalls || lawHub !== null
    },

    async getProfile(userId: string) {
      return await deps.repository.getProfileById(userId)
    },

    async updateAccountProfile(
      userId: string,
      input: {
        firstName?: string
        lastName?: string
        email?: string
        phone?: string
        avatarUrl?: string
      },
    ) {
      const existing = await deps.repository.getProfileById(userId)
      const hasNameInput = input.firstName !== undefined || input.lastName !== undefined
      let firstName = existing?.first_name?.trim() || ''
      let lastName = existing?.last_name?.trim() || ''
      let fullName = existing?.full_name?.trim() || joinLawHubFullName(firstName, lastName)

      if (hasNameInput) {
        const nameParts = requireLawHubNameParts({
          firstName: input.firstName,
          lastName: input.lastName,
        })
        assertAccountNamePartsHaveNoDigits(nameParts.firstName, nameParts.lastName)
        firstName = nameParts.firstName
        lastName = nameParts.lastName
        fullName = joinLawHubFullName(firstName, lastName)
      }

      const email = input.email?.trim().toLowerCase() || existing?.email || null
      const phone =
        input.phone !== undefined
          ? normalizeAccountPhone(input.phone)
          : existing?.phone ?? null
      const avatarUrl =
        input.avatarUrl !== undefined
          ? assertOwnedAvatarUrl(userId, input.avatarUrl)
          : existing?.avatar_url ?? null

      return await deps.repository.upsertProfile({
        id: userId,
        email,
        full_name: fullName || null,
        first_name: firstName || null,
        last_name: lastName || null,
        phone,
        avatar_url: avatarUrl,
        student_coaching_id: existing?.student_coaching_id ?? null,
      })
    },

    async markFirstTimeLoginComplete(userId: string) {
      const existing = await deps.repository.getProfileById(userId)
      const phone = existing?.phone?.trim() ?? ''
      const hasName = Boolean(
        (existing?.first_name?.trim() && existing?.last_name?.trim()) ||
          existing?.full_name?.trim(),
      )
      if (!hasName || !phone) {
        throw new Error('Complete onboarding name and phone before finishing first login')
      }
      return await deps.repository.markFirstTimeLogin(userId, false)
    },

    async trackSignupConversion(
      input: TrackSignupConversionInput,
    ): Promise<TrackSignupConversionResult> {
      const eventId = `signup:${input.userId}`
      const existing = await deps.repository.getProfileById(input.userId)
      if (existing?.signup_conversion_tracked_at) {
        return {
          tracked: false,
          alreadyTracked: true,
          eventId,
          email: existing.email ?? input.email ?? null,
          attribution: existing.signup_attribution,
        }
      }

      let authCreatedAt = input.authCreatedAt?.trim() || null
      if (!authCreatedAt) {
        try {
          authCreatedAt = await deps.repository.getAuthUserCreatedAt(input.userId)
        } catch {
          authCreatedAt = null
        }
      }

      const eligible = isSignupConversionEligible({
        authCreatedAt,
        isFirstTimeLogin: existing?.is_first_time_login ?? true,
      })
      if (!eligible) {
        return {
          tracked: false,
          ineligible: true,
          eventId,
          email: existing?.email ?? input.email ?? null,
          attribution: existing?.signup_attribution ?? null,
        }
      }

      const checkoutPlan = resolveSignupCheckoutPlan(
        input.checkoutPlan,
        input.userMetadataCheckoutPlan,
      )
      const location = input.signupLocation ?? null
      const country = location?.country?.trim() || null
      const hasLocation = Boolean(country || location?.region?.trim() || location?.city?.trim())
      let attribution = mergeSignupAttribution(
        input.attribution,
        input.userMetadataAttribution,
      )
      attribution = {
        ...(attribution ?? {}),
        checkout_plan: checkoutPlan,
        ...(country ? { country } : {}),
        ...(hasLocation && location
          ? {
              signup_location: {
                country: location.country,
                region: location.region,
                city: location.city,
              },
            }
          : {}),
      }

      const trackedAt = new Date().toISOString()
      const email = input.email?.trim() || existing?.email || null

      const { profile: claimed, won } = await deps.repository.claimSignupConversion({
        userId: input.userId,
        email,
        attribution,
        trackedAt,
      })

      // Another request claimed first (conditional update matched 0 rows).
      if (!won) {
        return {
          tracked: false,
          alreadyTracked: true,
          eventId,
          email: claimed.email ?? email,
          attribution: claimed.signup_attribution,
        }
      }

      await sendMetaCompleteRegistration({
        email,
        userId: input.userId,
        eventId,
        eventSourceUrl: input.eventSourceUrl,
        clientUserAgent: input.clientUserAgent,
        clientIpAddress: input.clientIpAddress,
        attribution,
      })

      await capturePostHogEvent({
        distinctId: input.userId,
        event: 'free_diagnostic_signup',
        properties: {
          ...(attribution ?? {}),
          user_id: input.userId,
          event_id: eventId,
          email: email ?? undefined,
        },
      })

      const notify = deps.notifySlackSignup ?? notifySlackSignup
      const storedLocation =
        readSignupLocationFromAttribution(claimed.signup_attribution) ??
        readSignupLocationFromAttribution(attribution)
      try {
        await notify({
          email: claimed.email ?? email ?? '',
          userId: input.userId,
          provider: input.provider ?? undefined,
          createdAt: authCreatedAt ?? undefined,
          landingPage: formatSignupLandingPage(attribution),
          utms: formatSignupUtms(attribution),
          intent: formatSignupIntent(checkoutPlan),
          location: storedLocation,
          fetchImpl: deps.fetchImpl,
        })
      } catch (error) {
        console.warn('Slack signup notify failed:', error)
      }

      return {
        tracked: true,
        eventId,
        email: claimed.email ?? email,
        attribution: claimed.signup_attribution ?? attribution,
      }
    },

    async requireAdmin(userId: string) {
      const profile = await deps.repository.getProfileById(userId)
      if (!profile || profile.role !== 'admin') {
        throw new AuthorizationError('Admin access required')
      }
      return profile
    },

    /** Merge a LawHub-shaped payload without calling LawHub (dev / manual sync). */
    async syncProfileFromLsacPayload(userId: string, lsac: LsacStudentPayload) {
      const row = mapLsacStudentToProfileUpsert(userId, lsac)
      return await deps.repository.upsertProfile(row)
    },

    async checkLawHubConnection() {
      if (skipLawHubCalls) return
      await requireLawHub().ensureToken()
    },

    /** GET studentEmails/{email} for the signed-in email only; upserts profile. */
    async syncProfileFromLawHubEmail(userId: string, email: string) {
      const normalizedEmail = assertLawHubEmailAllowed(email)
      if (skipLawHubCalls) {
        return await deps.repository.upsertProfile({
          id: userId,
          email: normalizedEmail,
          full_name: null,
          student_coaching_id: placeholderCoachingId(userId),
        })
      }
      const rows = await requireLawHub().findStudentsByEmail(normalizedEmail)
      if (rows.length === 0) {
        throw new Error('No LawHub student records found for this email')
      }
      const first = rows[0] as Record<string, unknown>
      return await syncRecordFromLawHub(userId, first)
    },

    /** GET students/{coachingId} using coaching id stored on the profile. */
    async refreshProfileFromLawHubCoachingId(userId: string) {
      if (skipLawHubCalls) {
        return await deps.repository.upsertProfile({
          id: userId,
          email: null,
          full_name: null,
          student_coaching_id: placeholderCoachingId(userId),
        })
      }
      const profile = await deps.repository.getProfileById(userId)
      const coachingId = profile?.student_coaching_id
      if (!coachingId) {
        throw new Error(
          'No student_coaching_id on profile; use lawhub-lookup-email or lawhub-invite first',
        )
      }
      const data = await requireLawHub().getStudentByCoachingId(coachingId)
      const record = data as Record<string, unknown>
      return await syncRecordFromLawHub(userId, record)
    },

    /**
     * Builds the LSAC confirm_email activation URL for the user's coaching id.
     * Does not call LawHub; only needs vendor id + profile coaching id.
     */
    async getLawHubConfirmEmailUrl(userId: string): Promise<string> {
      const env = parseLawHubEnv(Deno.env.toObject())
      if (!env) {
        throw new Error(
          'LawHub is not configured: set LAWHUB_SANDBOX (or LSAC_BASE_URL), LSAC_VENDOR_ID, LSAC_CLIENT_ID, LSAC_CLIENT_SECRET',
        )
      }
      const profile = await deps.repository.getProfileById(userId)
      const coachingId = profile?.student_coaching_id?.trim()
      if (!coachingId) {
        throw new Error(
          'No student_coaching_id on profile; complete LawHub invite first',
        )
      }
      return buildLsacConfirmEmailUrl({
        studentCoachingId: coachingId,
        vendorId: env.LSAC_VENDOR_ID,
        baseUrl: resolveLsacConfirmEmailBaseUrl(Deno.env.toObject()),
      })
    },

    /** Invite with PrepPlus included (doc §5 scenario 1). */
    async inviteStudentWithPrepPlusIncluded(
      userId: string,
      sessionEmail: string,
      input: { firstName: string; lastName: string },
    ) {
      return await this.inviteSelfViaLawHub(userId, sessionEmail, {
        firstName: input.firstName,
        lastName: input.lastName,
        isPrepPlusRequired: true,
        isPrepPlusIncludedFromVendor: true,
      })
    },

    /**
     * Vendor-included PrepPlus (doc §5 scenario 1). Requires active Stripe subscription.
     */
    async linkLawHubWithVendorPrepPlus(
      userId: string,
      sessionEmail: string,
      input: { firstName: string; lastName: string },
    ) {
      await requireVendorSubscription(userId)
      await linkLawHubWithFlags(userId, sessionEmail, input, {
        isPrepPlusRequired: true,
        isPrepPlusIncludedFromVendor: true,
      })
      return await this.refreshProfileFromLawHubCoachingId(userId)
    },

    /**
     * Existing LawHub PrepPlus (doc §5 scenario 2). Requires active Better LSAT subscription.
     */
    async linkLawHubWithExistingPrepPlus(
      userId: string,
      sessionEmail: string,
      input: { firstName: string; lastName: string },
    ) {
      await requireActiveSubscription(userId)
      await deps.repository.setPrepPlusSource(userId, 'existing_lsac')
      await linkLawHubWithFlags(userId, sessionEmail, input, {
        isPrepPlusRequired: true,
        isPrepPlusIncludedFromVendor: false,
      })
      return await this.refreshProfileFromLawHubCoachingId(userId)
    },

    /** @deprecated Use linkLawHubWithVendorPrepPlus or linkLawHubWithExistingPrepPlus */
    async linkLawHubAccount(
      userId: string,
      sessionEmail: string,
      input: { firstName: string; lastName: string },
    ) {
      return await this.linkLawHubWithVendorPrepPlus(userId, sessionEmail, input)
    },

    /**
     * After Stripe checkout: invite student via LawHub POST /students (idempotent).
     * Never throws — webhook must return 200 even when invite is skipped or fails.
     */
    async autoInviteLawHubAfterCheckout(
      ctx: LawHubCheckoutInviteContext,
    ): Promise<LawHubCheckoutInviteResult> {
      if (!skipLawHubCalls && !lawHub) {
        console.warn('LawHub not configured; skipping auto-invite after checkout')
        await recordLawHubInviteOutcome(ctx.userId, 'skipped', 'lawhub_not_configured')
        return { invited: false, reason: 'lawhub_not_configured' }
      }

      const profile = await deps.repository.getProfileById(ctx.userId)
      if (profile?.student_coaching_id?.trim()) {
        const snapshot = await deps.repository.getLatestStudentSnapshotByUserId(ctx.userId)
        if (snapshot?.linked === true) {
          await recordLawHubInviteOutcome(ctx.userId, 'skipped', 'already_linked')
          return { invited: false, reason: 'already_linked' }
        }
      }

      let email: string
      try {
        email = assertLawHubEmailAllowed(
          ctx.email?.trim().toLowerCase() ?? profile?.email?.trim().toLowerCase() ?? null,
        )
      } catch (error) {
        const reason = isLawHubIdentityError(error) && error.code === 'LAWHUB_EMAIL_PLUS_NOT_ALLOWED'
          ? 'invite_failed'
          : 'no_email'
        console.warn(`LawHub auto-invite skipped: ${reason} for user ${ctx.userId}`)
        await recordLawHubInviteOutcome(
          ctx.userId,
          'failed',
          isLawHubIdentityError(error) ? error.message : 'no_email',
        )
        return { invited: false, reason }
      }

      let nameInput: { firstName: string; lastName: string }
      try {
        nameInput = requireLawHubNameParts({
          firstName: profile?.first_name,
          lastName: profile?.last_name,
          fullName: profile?.full_name,
        })
      } catch {
        try {
          nameInput = requireLawHubNameParts({ fullName: ctx.customerName })
        } catch (error) {
          console.warn(`LawHub auto-invite skipped: no name for user ${ctx.userId}`)
          await recordLawHubInviteOutcome(
            ctx.userId,
            'failed',
            isLawHubIdentityError(error) ? error.message : 'no_name',
          )
          return { invited: false, reason: 'no_name' }
        }
      }

      try {
        await requireActiveSubscription(ctx.userId)
        if (ctx.includeLawHub) {
          await linkLawHubWithFlags(ctx.userId, email, nameInput, {
            isPrepPlusRequired: true,
            isPrepPlusIncludedFromVendor: true,
          })
        } else {
          await deps.repository.setPrepPlusSource(ctx.userId, 'existing_lsac')
          await linkLawHubWithFlags(ctx.userId, email, nameInput, {
            isPrepPlusRequired: true,
            isPrepPlusIncludedFromVendor: false,
          })
        }
        console.info(`LawHub auto-invite succeeded for user ${ctx.userId} (${email})`)
        await recordLawHubInviteOutcome(ctx.userId, 'invited')
        return { invited: true }
      } catch (error) {
        console.error(`LawHub auto-invite failed for user ${ctx.userId}:`, error)
        await recordLawHubInviteOutcome(
          ctx.userId,
          'failed',
          error instanceof Error ? error.message : 'invite_failed',
        )
        return { invited: false, reason: 'invite_failed' }
      }
    },

    /** POST students — email must match the authenticated user (enforced in controller). */
    async inviteSelfViaLawHub(
      userId: string,
      sessionEmail: string,
      input: {
        firstName: string
        lastName: string
        isPrepPlusRequired: boolean
        isPrepPlusIncludedFromVendor: boolean
      },
    ) {
      const email = assertLawHubEmailAllowed(sessionEmail)
      const nameParts = requireLawHubNameParts(input)
      if (skipLawHubCalls) {
        return await deps.repository.upsertProfile({
          id: userId,
          email,
          full_name: joinLawHubFullName(nameParts.firstName, nameParts.lastName),
          first_name: nameParts.firstName,
          last_name: nameParts.lastName,
          student_coaching_id: placeholderCoachingId(userId),
        })
      }
      const data = await requireLawHub().addOrInviteStudent({
        emailAddress: email,
        firstName: nameParts.firstName,
        lastName: nameParts.lastName,
        isPrepPlusRequired: input.isPrepPlusRequired,
        isPrepPlusIncludedFromVendor: input.isPrepPlusIncludedFromVendor,
      })
      const record = data as Record<string, unknown>
      return await syncRecordFromLawHub(userId, record)
    },

    /** POST upgradeStudent/{coachingId} for the current user's linked coaching id only. */
    async upgradeSelfInLawHub(userId: string) {
      if (skipLawHubCalls) {
        return {
          skipped: true,
          reason: 'LSAC_SKIP_CALLS=true',
          userId,
        }
      }
      const profile = await deps.repository.getProfileById(userId)
      const coachingId = profile?.student_coaching_id
      if (!coachingId) {
        throw new Error('No student_coaching_id on profile')
      }
      await requireLawHub().upgradeStudent(coachingId)
      const refreshed = await this.refreshProfileFromLawHubCoachingId(userId)
      return { upgraded: true, profile: refreshed }
    },

    async getLawHubTestInstancesForUser(userId: string) {
      if (skipLawHubCalls) {
        return []
      }
      const profile = await deps.repository.getProfileById(userId)
      const coachingId = profile?.student_coaching_id
      if (!coachingId) {
        throw new Error('No student_coaching_id on profile')
      }
      const data = await requireLawHub().getTestInstances(coachingId)
      const instances = Array.isArray(data) ? data : []
      await deps.repository.upsertTestInstances({
        userId,
        studentCoachingId: coachingId,
        instances,
      })
      return data
    },

    /** Required when exposing Official LSAC content after login. */
    async logLawHubContentAccess(
      userId: string,
      eventType: string,
      input?: { emailAddress?: string; metadata?: Record<string, unknown> },
    ) {
      if (skipLawHubCalls) {
        return
      }
      const profile = await deps.repository.getProfileById(userId)
      const coachingId = profile?.student_coaching_id
      if (!coachingId) {
        throw new Error('No student_coaching_id on profile')
      }
      const emailAddress =
        input?.emailAddress?.trim().toLowerCase() ??
        profile?.email?.trim().toLowerCase() ??
        null
      if (!emailAddress) {
        throw new Error('Email address is required for LawHub content access logging')
      }
      const eventDate = new Date().toISOString()
      const metadata = input?.metadata
      const requestPayload: Record<string, unknown> = {
        studentCoachingId: coachingId,
        emailAddress,
        eventType,
        eventDate,
      }
      if (metadata && Object.keys(metadata).length > 0) {
        requestPayload.metadata = metadata
      }
      try {
        const response =
          (await requireLawHub().logContentAccess({
            studentCoachingId: coachingId,
            emailAddress,
            eventType,
            eventDate,
            metadata,
          })) as Record<string, unknown> | null
        await deps.repository.insertLogEvent({
          userId,
          studentCoachingId: coachingId,
          eventType,
          statusCode: 200,
          success: true,
          requestPayload,
          responsePayload: response,
        })
      } catch (error) {
        await deps.repository.insertLogEvent({
          userId,
          studentCoachingId: coachingId,
          eventType,
          statusCode: null,
          success: false,
          errorMessage: error instanceof Error ? error.message : String(error),
          requestPayload,
          responsePayload: null,
        })
        throw error
      }
    },

    async logLawHubLogin(
      userId: string,
      sessionEmail: string,
      metadata?: Record<string, unknown>,
    ) {
      return await this.logLawHubContentAccess(userId, 'Login', {
        emailAddress: sessionEmail,
        metadata,
      })
    },

    async saveOnboarding(
      userId: string,
      input: {
        firstName?: string
        lastName?: string
        /** @deprecated Prefer firstName + lastName */
        fullName?: string
        phone?: string
        username?: string | null
        plannedLsatWindow?: string | null
        plannedLsatDate?: string | null
        lawSchoolCycle?: string | null
        goalScore?: unknown
        startingScore?: unknown
        studyDays?: string[]
        studyHoursLabel?: string | null
        wantsLessons?: boolean
      },
    ): Promise<{ profile: ProfileRow; preferences: StudentStudyPreferencesDto }> {
      const goalScore = parseLsatScoreValue(input.goalScore)
      const startingScore = parseLsatScoreValue(input.startingScore)
      const nameParts = requireLawHubNameParts({
        firstName: input.firstName,
        lastName: input.lastName,
        fullName: input.fullName,
      })

      const existing = await deps.repository.getProfileById(userId)
      const phoneInput =
        typeof input.phone === 'string' && input.phone.trim()
          ? input.phone
          : existing?.phone ?? ''
      const phone = normalizeAccountPhone(phoneInput)
      if (!phone) {
        throw new Error('Phone is required')
      }
      const profile = await deps.repository.upsertProfile({
        id: userId,
        email: existing?.email ?? null,
        full_name: joinLawHubFullName(nameParts.firstName, nameParts.lastName),
        first_name: nameParts.firstName,
        last_name: nameParts.lastName,
        phone,
        student_coaching_id: existing?.student_coaching_id ?? null,
      })

      const preferencesRow = await deps.repository.upsertStudyPreferences({
        userId,
        username: input.username?.trim() || null,
        plannedLsatWindow: input.plannedLsatWindow ?? null,
        plannedLsatDate: input.plannedLsatDate ?? null,
        lawSchoolCycle: input.lawSchoolCycle?.trim() || null,
        goalScore,
        startingScore,
        studyDays: input.studyDays ?? [],
        studyHoursLabel: input.studyHoursLabel ?? null,
        wantsLessons: input.wantsLessons ?? false,
      })

      if (startingScore != null) {
        const existing = await deps.repository.listOfficialLsatScores(userId)
        const hasStarting = existing.some((s) => s.test_label === 'Starting score')
        if (!hasStarting) {
          await deps.repository.upsertOfficialLsatScore({
            userId,
            testLabel: 'Starting score',
            scaledScore: startingScore,
            sortOrder: 0,
          })
        }
      }

      // Clear first-login here so a failed follow-up completeFirstLogin cannot
      // trap returning students on /onboarding forever.
      const completedProfile = profile.is_first_time_login
        ? await deps.repository.markFirstTimeLogin(userId, false)
        : profile

      return {
        profile: completedProfile,
        preferences: mapStudyPreferencesRow(preferencesRow),
      }
    },

    async getStudyContext(userId: string): Promise<{
      preferences: StudentStudyPreferencesDto | null
      officialScores: OfficialLsatScoreDto[]
    }> {
      const [preferencesRow, scoreRows] = await Promise.all([
        deps.repository.getStudyPreferencesByUserId(userId),
        deps.repository.listOfficialLsatScores(userId),
      ])
      return {
        preferences: preferencesRow ? mapStudyPreferencesRow(preferencesRow) : null,
        officialScores: scoreRows.map(mapOfficialScoreRow),
      }
    },

    async updateStudyPreferences(
      userId: string,
      input: {
        plannedLsatDate?: string | null
        plannedLsatWindow?: string | null
        lawSchoolCycle?: string | null
        goalScore?: number | null
        extraTimeSetting?: 'none' | '1.5x' | '2x' | 'custom'
        extraTimeCustomMinutes?: number | null
      },
    ): Promise<StudentStudyPreferencesDto> {
      const row = await deps.repository.upsertStudyPreferences({
        userId,
        plannedLsatDate: input.plannedLsatDate,
        plannedLsatWindow: input.plannedLsatWindow,
        lawSchoolCycle: input.lawSchoolCycle,
        goalScore: input.goalScore,
        extraTimeSetting: input.extraTimeSetting,
        extraTimeCustomMinutes: input.extraTimeCustomMinutes,
      })
      return mapStudyPreferencesRow(row)
    },

    async upsertOfficialScore(
      userId: string,
      input: {
        id?: string
        testLabel: string
        testDate?: string | null
        scaledScore?: number | null
        sortOrder?: number
      },
    ): Promise<OfficialLsatScoreDto> {
      const label = input.testLabel.trim()
      if (!label) throw new Error('testLabel is required')
      const row = await deps.repository.upsertOfficialLsatScore({
        userId,
        id: input.id,
        testLabel: label,
        testDate: input.testDate ?? null,
        scaledScore: input.scaledScore ?? null,
        sortOrder: input.sortOrder,
      })
      return mapOfficialScoreRow(row)
    },

    async adminListProfiles(userId: string, limit = 200) {
      await this.requireAdmin(userId)
      return await deps.repository.listProfiles(limit)
    },

    async adminListLsacStudentSnapshots(userId: string, limit = 200) {
      await this.requireAdmin(userId)
      return await deps.repository.listLsacStudentSnapshots(limit)
    },

    async adminListLsacTestInstances(userId: string, limit = 200) {
      await this.requireAdmin(userId)
      return await deps.repository.listLsacTestInstances(limit)
    },

    async adminListLsacLogEvents(userId: string, limit = 200) {
      await this.requireAdmin(userId)
      return await deps.repository.listLsacLogEvents(limit)
    },
  }
}

export type UsersService = ReturnType<typeof createUsersService>
