import { assertEquals, assertRejects } from 'jsr:@std/assert@1'
import { isLawHubStudentEmailNotFoundError, LawHubApiError, type LawHubClient } from '../_shared/lawhub-client.ts'
import type {
  LatestLsacSnapshotRow,
  LsacLogEventRow,
  LsacStudentSnapshotRow,
  LsacTestInstanceRow,
  ProfileRow,
  UsersRepository,
} from './users.repository.ts'
import {
  createUsersService,
  isSignupConversionEligible,
  mergeSignupAttribution,
  resolveSignupCheckoutPlan,
} from './users.service.ts'

/** Test doubles often only mock getStudentsByEmail; wire findStudentsByEmail for service code. */
function withEmailLookup(
  lawHub: Record<string, unknown> & {
    getStudentsByEmail?: (email: string) => Promise<unknown>
    findStudentsByEmail?: (email: string) => Promise<unknown[]>
  },
): LawHubClient {
  const getStudentsByEmail =
    lawHub.getStudentsByEmail ?? (async () => {
      throw new Error('getStudentsByEmail not mocked')
    })
  return {
    ...lawHub,
    async findStudentsByEmail(email: string) {
      if (lawHub.findStudentsByEmail) return lawHub.findStudentsByEmail(email)
      try {
        const data = await getStudentsByEmail(email)
        if (Array.isArray(data)) return data
        if (data != null && typeof data === 'object') return [data]
        return []
      } catch (error) {
        if (isLawHubStudentEmailNotFoundError(error)) return []
        throw error
      }
    },
  } as unknown as LawHubClient
}

const STRIPE_TEST_ENV: Record<string, string> = {
  STRIPE_SECRET_KEY_TEST: 'sk_test',
  STRIPE_WEBHOOK_SECRET_TEST: 'whsec',
  STRIPE_PUBLISHABLE_KEY_TEST: 'pk_test',
  STRIPE_PRICE_ID_CORE_TEST: 'price_core_test',
  STRIPE_PRICE_ID_CORE_3_MONTH_TEST: 'price_core_3_month_test',
  STRIPE_PRICE_ID_CORE_6_MONTH_TEST: 'price_core_6_month_test',
  STRIPE_PRICE_ID_LIVE_MONTHLY_TEST: 'price_live_test',
  STRIPE_PRICE_ID_LSAC_YEARLY_TEST: 'price_lsac_test',
  SUPABASE_URL: 'https://abc.supabase.co',
}

async function withStripeTestEnv(run: () => Promise<void>): Promise<void> {
  const previous = { ...Deno.env.toObject() }
  for (const [key, value] of Object.entries(STRIPE_TEST_ENV)) {
    Deno.env.set(key, value)
  }
  try {
    await run()
  } finally {
    for (const key of Object.keys(STRIPE_TEST_ENV)) {
      Deno.env.delete(key)
    }
    for (const [key, value] of Object.entries(previous)) {
      if (value != null) Deno.env.set(key, value)
    }
  }
}

function mockRepo(overrides: Record<string, unknown> = {}): UsersRepository {
  const baseRow: ProfileRow = {
    id: 'x',
    email: null,
    full_name: null,
    first_name: null,
    last_name: null,
    phone: null,
    avatar_url: null,
    role: 'student',
    student_coaching_id: null,
    stripe_customer_id: null,
    prep_plus_source: null,
    lawhub_invite_status: null,
    lawhub_invite_last_error: null,
    lawhub_invited_at: null,
    is_first_time_login: true,
    signup_conversion_tracked_at: null,
    signup_attribution: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }

  return {
    getProfileById:
      (overrides.getProfileById as UsersRepository['getProfileById']) ??
      (async (id: string) => ({ ...baseRow, id })),
    upsertProfile:
      (overrides.upsertProfile as UsersRepository['upsertProfile']) ??
      (async (row) => ({ ...baseRow, ...row } as ProfileRow)),
    insertStudentSnapshot:
      (overrides.insertStudentSnapshot as UsersRepository['insertStudentSnapshot']) ??
      (async () => {}),
    upsertTestInstances:
      (overrides.upsertTestInstances as UsersRepository['upsertTestInstances']) ??
      (async () => {}),
    insertLogEvent:
      (overrides.insertLogEvent as UsersRepository['insertLogEvent']) ??
      (async () => {}),
    listProfiles:
      (overrides.listProfiles as UsersRepository['listProfiles']) ??
      (async () => []),
    listLsacStudentSnapshots:
      (overrides.listLsacStudentSnapshots as UsersRepository['listLsacStudentSnapshots']) ??
      (async () => []),
    listLsacTestInstances:
      (overrides.listLsacTestInstances as UsersRepository['listLsacTestInstances']) ??
      (async () => []),
    listLsacLogEvents:
      (overrides.listLsacLogEvents as UsersRepository['listLsacLogEvents']) ??
      (async () => []),
    getLatestStudentSnapshotByUserId:
      (overrides.getLatestStudentSnapshotByUserId as UsersRepository['getLatestStudentSnapshotByUserId']) ??
      (async () => null),
    markFirstTimeLogin:
      (overrides.markFirstTimeLogin as UsersRepository['markFirstTimeLogin']) ??
      (async (userId, isFirstTimeLogin) => ({ ...baseRow, id: userId, is_first_time_login: isFirstTimeLogin })),
    getAuthUserCreatedAt:
      (overrides.getAuthUserCreatedAt as UsersRepository['getAuthUserCreatedAt']) ??
      (async () => new Date().toISOString()),
    claimSignupConversion:
      (overrides.claimSignupConversion as UsersRepository['claimSignupConversion']) ??
      (async (input) => ({
        profile: {
          ...baseRow,
          id: input.userId,
          email: input.email,
          signup_conversion_tracked_at: input.trackedAt,
          signup_attribution: input.attribution,
        },
        won: true,
      })),
    getStudyPreferencesByUserId:
      (overrides.getStudyPreferencesByUserId as UsersRepository['getStudyPreferencesByUserId']) ??
      (async () => null),
    upsertStudyPreferences:
      (overrides.upsertStudyPreferences as UsersRepository['upsertStudyPreferences']) ??
      (async (input) => ({
        user_id: input.userId,
        username: input.username ?? null,
        planned_lsat_window: input.plannedLsatWindow ?? null,
        planned_lsat_date: input.plannedLsatDate ?? null,
        law_school_cycle: input.lawSchoolCycle ?? null,
        goal_score: input.goalScore ?? null,
        starting_score: input.startingScore ?? null,
        study_days: input.studyDays ?? [],
        study_hours_label: input.studyHoursLabel ?? null,
        wants_lessons: input.wantsLessons ?? false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      })),
    listOfficialLsatScores:
      (overrides.listOfficialLsatScores as UsersRepository['listOfficialLsatScores']) ??
      (async () => []),
    upsertOfficialLsatScore:
      (overrides.upsertOfficialLsatScore as UsersRepository['upsertOfficialLsatScore']) ??
      (async (input) => ({
        id: input.id ?? 'score-1',
        user_id: input.userId,
        test_label: input.testLabel,
        test_date: input.testDate ?? null,
        scaled_score: input.scaledScore ?? null,
        sort_order: input.sortOrder ?? 0,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      })),
    setPrepPlusSource:
      (overrides.setPrepPlusSource as UsersRepository['setPrepPlusSource']) ??
      (async () => {}),
    setLawHubInviteOutcome:
      (overrides.setLawHubInviteOutcome as UsersRepository['setLawHubInviteOutcome']) ??
      (async () => {}),
    hasActiveSubscription:
      (overrides.hasActiveSubscription as UsersRepository['hasActiveSubscription']) ??
      (async () => false),
  } as UsersRepository
}

Deno.test('createUsersService.getProfile delegates to repository', async () => {
  let seenId: string | undefined
  const repository = mockRepo({
    getProfileById: async (id) => {
      seenId = id
      return {
        id,
        email: 'a@b.com',
        full_name: 'Test',
        role: 'student',
        student_coaching_id: null,
        is_first_time_login: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }
    },
  })

  const service = createUsersService({ repository })
  const profile = await service.getProfile('user-1')

  assertEquals(seenId, 'user-1')
  assertEquals(profile?.email, 'a@b.com')
})

Deno.test('createUsersService.updateAccountProfile stores first and last name', async () => {
  let savedRow: {
    full_name: string | null
    first_name?: string | null
    last_name?: string | null
    phone?: string | null
    email: string | null
    student_coaching_id: string | null
  } | undefined
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'student@example.com',
      full_name: 'Old Name',
      first_name: 'Old',
      last_name: 'Name',
      phone: '+15551234567',
      role: 'student',
      student_coaching_id: 'coach-1',
      stripe_customer_id: null,
      prep_plus_source: null,
      lawhub_invite_status: null,
      lawhub_invite_last_error: null,
      lawhub_invited_at: null,
      is_first_time_login: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    upsertProfile: async (row) => {
      savedRow = row
      return {
        id: row.id,
        email: row.email,
        full_name: row.full_name,
        first_name: row.first_name ?? null,
        last_name: row.last_name ?? null,
        phone: row.phone ?? null,
        role: 'student',
        student_coaching_id: row.student_coaching_id,
        stripe_customer_id: null,
        prep_plus_source: null,
        lawhub_invite_status: null,
        lawhub_invite_last_error: null,
        lawhub_invited_at: null,
        is_first_time_login: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }
    },
  })

  const service = createUsersService({ repository })
  const profile = await service.updateAccountProfile('user-1', {
    firstName: 'Jane',
    lastName: 'Student',
  })

  assertEquals(profile.full_name, 'Jane Student')
  assertEquals(savedRow?.first_name, 'Jane')
  assertEquals(savedRow?.last_name, 'Student')
  assertEquals(savedRow?.phone, '+15551234567')
  assertEquals(savedRow?.email, 'student@example.com')
  assertEquals(savedRow?.student_coaching_id, 'coach-1')
})

Deno.test('createUsersService.updateAccountProfile stores phone', async () => {
  let savedRow: { phone?: string | null } | undefined
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'student@example.com',
      full_name: 'Jane Student',
      first_name: 'Jane',
      last_name: 'Student',
      phone: null,
      role: 'student',
      student_coaching_id: null,
      stripe_customer_id: null,
      prep_plus_source: null,
      lawhub_invite_status: null,
      lawhub_invite_last_error: null,
      lawhub_invited_at: null,
      is_first_time_login: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    upsertProfile: async (row) => {
      savedRow = row
      return {
        id: row.id,
        email: row.email,
        full_name: row.full_name,
        first_name: row.first_name ?? null,
        last_name: row.last_name ?? null,
        phone: row.phone ?? null,
        role: 'student',
        student_coaching_id: row.student_coaching_id,
        stripe_customer_id: null,
        prep_plus_source: null,
        lawhub_invite_status: null,
        lawhub_invite_last_error: null,
        lawhub_invited_at: null,
        is_first_time_login: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }
    },
  })

  const service = createUsersService({ repository })
  const profile = await service.updateAccountProfile('user-1', { phone: ' +1 555 987 6543 ' })

  assertEquals(profile.phone, '+1 555 987 6543')
  assertEquals(savedRow?.phone, '+1 555 987 6543')
})

Deno.test('createUsersService.updateAccountProfile rejects missing last name', async () => {
  const service = createUsersService({ repository: mockRepo() })

  await assertRejects(
    () => service.updateAccountProfile('user-1', { firstName: 'Jane', lastName: '   ' }),
    Error,
    'First and last name are required',
  )
})

Deno.test('createUsersService.updateAccountProfile rejects names that include numbers', async () => {
  const service = createUsersService({ repository: mockRepo() })

  await assertRejects(
    () => service.updateAccountProfile('user-1', { firstName: 'Assad1212', lastName: 'Siyi' }),
    Error,
    'Name cannot include numbers',
  )
  await assertRejects(
    () => service.updateAccountProfile('user-1', { firstName: 'Assad', lastName: 'Siyi2' }),
    Error,
    'Name cannot include numbers',
  )
})

Deno.test('createUsersService.updateAccountProfile rejects phone values with letters', async () => {
  const service = createUsersService({ repository: mockRepo() })

  await assertRejects(
    () => service.updateAccountProfile('user-1', { phone: 'aaa1133' }),
    Error,
    'Phone number cannot include letters',
  )
})

Deno.test('createUsersService.updateAccountProfile rejects phone values that are too short', async () => {
  const service = createUsersService({ repository: mockRepo() })

  await assertRejects(
    () => service.updateAccountProfile('user-1', { phone: '123' }),
    Error,
    'Enter a valid phone number',
  )
})

Deno.test('createUsersService.updateAccountProfile stores owned avatar URL', async () => {
  let savedRow: { avatar_url?: string | null } | undefined
  const avatarUrl =
    'https://ymitqvbxrauychrkkhqp.supabase.co/storage/v1/object/public/avatars/user-1/abc.webp'
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'student@example.com',
      full_name: 'Jane Student',
      first_name: 'Jane',
      last_name: 'Student',
      phone: null,
      avatar_url: null,
      role: 'student',
      student_coaching_id: null,
      stripe_customer_id: null,
      prep_plus_source: null,
      lawhub_invite_status: null,
      lawhub_invite_last_error: null,
      lawhub_invited_at: null,
      is_first_time_login: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    upsertProfile: async (row) => {
      savedRow = row
      return {
        id: row.id,
        email: row.email,
        full_name: row.full_name,
        first_name: row.first_name ?? null,
        last_name: row.last_name ?? null,
        phone: row.phone ?? null,
        avatar_url: row.avatar_url ?? null,
        role: 'student',
        student_coaching_id: row.student_coaching_id,
        stripe_customer_id: null,
        prep_plus_source: null,
        lawhub_invite_status: null,
        lawhub_invite_last_error: null,
        lawhub_invited_at: null,
        is_first_time_login: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }
    },
  })

  const service = createUsersService({ repository })
  const profile = await service.updateAccountProfile('user-1', { avatarUrl })

  assertEquals(profile.avatar_url, avatarUrl)
  assertEquals(savedRow?.avatar_url, avatarUrl)
})

Deno.test('createUsersService.updateAccountProfile rejects avatar URL outside own folder', async () => {
  const service = createUsersService({ repository: mockRepo() })

  await assertRejects(
    () =>
      service.updateAccountProfile('user-1', {
        avatarUrl:
          'https://ymitqvbxrauychrkkhqp.supabase.co/storage/v1/object/public/avatars/other-user/abc.webp',
      }),
    Error,
    'Avatar must be uploaded to your profile storage folder',
  )
})

Deno.test('createUsersService.getEntitlementState returns full access when linked and eligible', async () => {
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'student@example.com',
      full_name: 'Student',
      role: 'student',
      student_coaching_id: 'coach-1',
      is_first_time_login: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    getLatestStudentSnapshotByUserId: async () => ({
      student_coaching_id: 'coach-1',
      linked: true,
      subscription_type: 'LawHub Advantage',
      fetched_at: '2026-01-02T00:00:00Z',
    }),
  })
  const service = createUsersService({ repository })
  const entitlement = await service.getEntitlementState('user-1')
  assertEquals(entitlement.isLsacLinked, true)
  assertEquals(entitlement.isLsacEligible, true)
  assertEquals(entitlement.hasActiveCore, true)
  assertEquals(entitlement.accessState, 'FULL_ACCESS')
})

Deno.test('createUsersService.getEntitlementState blocks when LSAC snapshot is missing', async () => {
  const previous = Deno.env.get('LSAC_REQUIRE_LINK_WALL')
  Deno.env.set('LSAC_REQUIRE_LINK_WALL', 'true')
  try {
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'student@example.com',
      full_name: 'Student',
      role: 'student',
      student_coaching_id: 'coach-1',
      is_first_time_login: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    getLatestStudentSnapshotByUserId: async () => null,
  })
  const service = createUsersService({ repository })
  const entitlement = await service.getEntitlementState('user-1')
  assertEquals(entitlement.isLsacLinked, true)
  assertEquals(entitlement.isLsacEligible, false)
  assertEquals(entitlement.accessState, 'LSAC_REQUIRED')
  } finally {
    if (previous === undefined) Deno.env.delete('LSAC_REQUIRE_LINK_WALL')
    else Deno.env.set('LSAC_REQUIRE_LINK_WALL', previous)
  }
})

Deno.test('createUsersService.syncProfileFromLsacPayload upserts mapped row', async () => {
  let upserted: import('./users.mapper.ts').ProfileUpsertInput | undefined
  const repository = mockRepo({
    upsertProfile: async (row) => {
      upserted = row
      return {
        id: row.id,
        email: row.email,
        full_name: row.full_name,
        role: 'student',
        student_coaching_id: row.student_coaching_id,
        is_first_time_login: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }
    },
  })

  const service = createUsersService({ repository })
  await service.syncProfileFromLsacPayload('uid', {
    emailAddress: 'E@E.COM',
    firstName: 'F',
    lastName: 'L',
    studentCoachingId: 'scid',
  })

  assertEquals(upserted?.id, 'uid')
  assertEquals(upserted?.email, 'e@e.com')
  assertEquals(upserted?.student_coaching_id, 'scid')
})

Deno.test('createUsersService with lawHub null cannot call LawHub', async () => {
  const service = createUsersService({
    repository: mockRepo(),
    lawHub: null,
  })
  assertEquals(service.isLawHubConfigured(), false)
  await assertRejects(
    () => service.checkLawHubConnection(),
    Error,
    'LawHub is not configured',
  )
})

Deno.test('createUsersService.syncProfileFromLawHubEmail uses LawHub client', async () => {
  let upserted: import('./users.mapper.ts').ProfileUpsertInput | undefined
  let snapshotCoachingId: string | undefined
  const lawHub = {
    async ensureToken() {},
    async getStudentsByEmail(email: string) {
      assertEquals(email, 'stu@example.com')
      return [
        {
          studentCoachingId: 'c-1',
          emailAddress: 'STU@EXAMPLE.COM',
          firstName: 'Sam',
          lastName: 'Student',
        },
      ]
    },
    async getStudentByCoachingId() {
      throw new Error('not used')
    },
    async addOrInviteStudent() {
      throw new Error('not used')
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent() {
      throw new Error('not used')
    },
    async getTestInstances() {
      throw new Error('not used')
    },
    async logContentAccess() {
      throw new Error('not used')
    },
  }

  const repository = mockRepo({
    upsertProfile: async (row) => {
      upserted = row
      return {
        id: row.id,
        email: row.email,
        full_name: row.full_name,
        role: 'student',
        student_coaching_id: row.student_coaching_id,
        is_first_time_login: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }
    },
    insertStudentSnapshot: async (input) => {
      snapshotCoachingId = input.studentCoachingId
    },
  })

  const service = createUsersService({ repository, lawHub: withEmailLookup(lawHub) })
  await service.syncProfileFromLawHubEmail('user-9', 'stu@example.com')

  assertEquals(upserted?.student_coaching_id, 'c-1')
  assertEquals(upserted?.email, 'stu@example.com')
  assertEquals(upserted?.full_name, 'Sam Student')
  assertEquals(snapshotCoachingId, 'c-1')
})

Deno.test('createUsersService.getLawHubTestInstancesForUser persists instances', async () => {
  let upsertCount = 0
  const lawHub = {
    async ensureToken() {},
    async getStudentsByEmail() {
      throw new Error('not used')
    },
    async getStudentByCoachingId() {
      throw new Error('not used')
    },
    async addOrInviteStudent() {
      throw new Error('not used')
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent() {
      throw new Error('not used')
    },
    async getTestInstances() {
      return [{ testInstanceId: 'ti-1', isCompleted: true }]
    },
    async logContentAccess() {
      throw new Error('not used')
    },
  } as unknown as LawHubClient

  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: null,
      full_name: null,
      role: 'student',
      student_coaching_id: 'coach-1',
      is_first_time_login: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    upsertTestInstances: async () => {
      upsertCount += 1
    },
  })
  const service = createUsersService({ repository, lawHub })
  await service.getLawHubTestInstancesForUser('u-1')
  assertEquals(upsertCount, 1)
})

Deno.test('createUsersService.adminListProfiles rejects non-admin users', async () => {
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'student@example.com',
      full_name: 'Student',
      role: 'student',
      student_coaching_id: 'coach-1',
      is_first_time_login: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
  })
  const service = createUsersService({ repository })
  await assertRejects(
    () => service.adminListProfiles('user-1'),
    Error,
    'Admin access required',
  )
})

Deno.test('createUsersService.adminListProfiles allows admin users', async () => {
  let listCalled = false
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'admin@example.com',
      full_name: 'Admin',
      role: 'admin',
      student_coaching_id: null,
      is_first_time_login: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    listProfiles: async () => {
      listCalled = true
      return []
    },
  })
  const service = createUsersService({ repository })
  const rows = await service.adminListProfiles('admin-1', 10)
  assertEquals(listCalled, true)
  assertEquals(rows.length, 0)
})

Deno.test('createUsersService.inviteSelfViaLawHub skips outbound call when LSAC_SKIP_CALLS=true', async () => {
  const previous = Deno.env.get('LSAC_SKIP_CALLS')
  Deno.env.set('LSAC_SKIP_CALLS', 'true')
  try {
    let upserted: import('./users.mapper.ts').ProfileUpsertInput | undefined
    const repository = mockRepo({
      upsertProfile: async (row) => {
        upserted = row
        return {
          id: row.id,
          email: row.email,
          full_name: row.full_name,
          role: 'student',
          student_coaching_id: row.student_coaching_id,
          is_first_time_login: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        }
      },
    })
    const service = createUsersService({ repository, lawHub: null })
    const out = await service.inviteSelfViaLawHub('u-1', 'test@example.com', {
      firstName: 'Test',
      lastName: 'User',
      isPrepPlusRequired: false,
      isPrepPlusIncludedFromVendor: false,
    })

    assertEquals(out.student_coaching_id, 'pending-u-1')
    assertEquals(upserted?.email, 'test@example.com')
    assertEquals(upserted?.full_name, 'Test User')
  } finally {
    if (previous === undefined) {
      Deno.env.delete('LSAC_SKIP_CALLS')
    } else {
      Deno.env.set('LSAC_SKIP_CALLS', previous)
    }
  }
})

Deno.test('createUsersService rejects email addresses containing plus for LawHub', async () => {
  const service = createUsersService({
    repository: mockRepo(),
    lawHub: { async ensureToken() {} } as unknown as LawHubClient,
  })
  await assertRejects(
    () => service.syncProfileFromLawHubEmail('u-1', 'stu+tag@example.com'),
    Error,
    'LSAC policy does not allow',
  )
})

Deno.test('createUsersService.upgradeSelfInLawHub refreshes profile after upgrade', async () => {
  let upgraded = false
  let refreshedCoachingId: string | undefined
  const lawHub = {
    async ensureToken() {},
    async getStudentsByEmail() {
      throw new Error('not used')
    },
    async getStudentByCoachingId(coachingId: string) {
      refreshedCoachingId = coachingId
      return {
        studentCoachingId: coachingId,
        emailAddress: 'stu@example.com',
        firstName: 'Sam',
        lastName: 'Student',
        linked: true,
        subscriptionType: 'PrepPlus',
      }
    },
    async addOrInviteStudent() {
      throw new Error('not used')
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent(coachingId: string) {
      upgraded = true
      assertEquals(coachingId, 'coach-1')
      return { subscriptionType: 'PrepPlus' }
    },
    async getTestInstances() {
      throw new Error('not used')
    },
    async logContentAccess() {
      throw new Error('not used')
    },
  } as unknown as LawHubClient

  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'stu@example.com',
      full_name: 'Sam Student',
      role: 'student',
      student_coaching_id: 'coach-1',
      is_first_time_login: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
  })

  const service = createUsersService({ repository, lawHub })
  const result = await service.upgradeSelfInLawHub('u-1')
  assertEquals(upgraded, true)
  assertEquals(refreshedCoachingId, 'coach-1')
  assertEquals(result.upgraded, true)
  assertEquals(result.profile?.student_coaching_id, 'coach-1')
})

Deno.test('createUsersService.logLawHubLogin forwards metadata to LawHub log API', async () => {
  let loggedPayload: Record<string, unknown> | undefined
  const lawHub = {
    async ensureToken() {},
    async getStudentsByEmail() {
      throw new Error('not used')
    },
    async getStudentByCoachingId() {
      throw new Error('not used')
    },
    async addOrInviteStudent() {
      throw new Error('not used')
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent() {
      throw new Error('not used')
    },
    async getTestInstances() {
      throw new Error('not used')
    },
    async logContentAccess(payload: Record<string, unknown>) {
      loggedPayload = payload
      return { ok: true }
    },
  } as unknown as LawHubClient

  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: null,
      full_name: null,
      role: 'student',
      student_coaching_id: 'coach-9',
      is_first_time_login: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    insertLogEvent: async () => {},
  })

  const service = createUsersService({ repository, lawHub })
  await service.logLawHubLogin('u-1', 'student@example.com', {
    userAgent: 'vitest',
    ipAddress: '127.0.0.1',
  })

  assertEquals(loggedPayload?.eventType, 'Login')
  assertEquals(loggedPayload?.emailAddress, 'student@example.com')
  assertEquals((loggedPayload?.metadata as Record<string, string>).userAgent, 'vitest')
})

Deno.test('createUsersService.linkLawHubAccount invites when email lookup misses', async () => {
  let invited = false
  const lawHub = {
    async ensureToken() {},
    async getStudentsByEmail() {
      return []
    },
    async getStudentByCoachingId(coachingId: string) {
      return {
        studentCoachingId: coachingId,
        emailAddress: 'new@example.com',
        firstName: 'New',
        lastName: 'Student',
        linked: false,
        subscriptionType: 'PrepPlus',
      }
    },
    async addOrInviteStudent() {
      invited = true
      return {
        studentCoachingId: 'coach-new',
        emailAddress: 'new@example.com',
        firstName: 'New',
        lastName: 'Student',
        linked: false,
      }
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent() {
      throw new Error('not used')
    },
    async getTestInstances() {
      throw new Error('not used')
    },
    async logContentAccess() {
      throw new Error('not used')
    },
  } as unknown as LawHubClient

  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'new@example.com',
      full_name: 'New Student',
      role: 'student',
      student_coaching_id: 'coach-new',
      is_first_time_login: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
  })

  const service = createUsersService({ repository, lawHub: withEmailLookup(lawHub) })
  const profile = await service.linkLawHubAccount('u-1', 'new@example.com', {
    firstName: 'New',
    lastName: 'Student',
  })
  assertEquals(invited, true)
  assertEquals(profile.student_coaching_id, 'coach-new')
})

Deno.test('createUsersService.linkLawHubWithExistingPrepPlus invites when LawHub email lookup is 404', async () => {
  let invited = false
  const lawHub = {
    async ensureToken() {},
    async getStudentsByEmail() {
      throw new LawHubApiError({
        status: 404,
        body: '{"statusCode":404,"error":"Student with email new@example.com not found!"}',
        method: 'GET',
        path: '/api/vendor/vendor/studentEmails/new%40example.com',
      })
    },
    async getStudentByCoachingId(coachingId: string) {
      return {
        studentCoachingId: coachingId,
        emailAddress: 'new@example.com',
        firstName: 'New',
        lastName: 'Student',
        linked: false,
        subscriptionType: 'PrepPlus',
      }
    },
    async addOrInviteStudent(payload: Record<string, unknown>) {
      invited = true
      assertEquals(payload.isPrepPlusIncludedFromVendor, false)
      return {
        studentCoachingId: 'coach-new',
        emailAddress: 'new@example.com',
        firstName: 'New',
        lastName: 'Student',
        linked: false,
      }
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent() {
      throw new Error('not used')
    },
    async getTestInstances() {
      throw new Error('not used')
    },
    async logContentAccess() {
      throw new Error('not used')
    },
  } as unknown as LawHubClient

  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'new@example.com',
      full_name: 'New Student',
      role: 'student',
      student_coaching_id: 'coach-new',
      stripe_customer_id: null,
      prep_plus_source: 'existing_lsac',
      is_first_time_login: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
  })

  const service = createUsersService({ repository, lawHub: withEmailLookup(lawHub) })
  const profile = await service.linkLawHubWithExistingPrepPlus('u-1', 'new@example.com', {
    firstName: 'New',
    lastName: 'Student',
  })
  assertEquals(invited, true)
  assertEquals(profile.student_coaching_id, 'coach-new')
})

Deno.test('saveOnboarding upserts profile and preferences and seeds starting score', async () => {
  let scoreUpserted = false
  let firstLoginCleared = false
  let savedPhone: string | null | undefined
  const repository = mockRepo({
    upsertProfile: async (row) => {
      savedPhone = row.phone ?? null
      return {
        id: row.id,
        email: row.email,
        full_name: row.full_name,
        first_name: row.first_name ?? null,
        last_name: row.last_name ?? null,
        phone: row.phone ?? null,
        role: 'student',
        student_coaching_id: row.student_coaching_id,
        stripe_customer_id: null,
        prep_plus_source: null,
        lawhub_invite_status: null,
        lawhub_invite_last_error: null,
        lawhub_invited_at: null,
        is_first_time_login: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }
    },
    markFirstTimeLogin: async (userId, isFirstTimeLogin) => {
      firstLoginCleared = isFirstTimeLogin === false
      return {
        id: userId,
        email: null,
        full_name: 'Ada Lovelace',
        first_name: 'Ada',
        last_name: 'Lovelace',
        phone: savedPhone ?? null,
        role: 'student',
        student_coaching_id: null,
        stripe_customer_id: null,
        prep_plus_source: null,
        lawhub_invite_status: null,
        lawhub_invite_last_error: null,
        lawhub_invited_at: null,
        is_first_time_login: isFirstTimeLogin,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }
    },
    upsertOfficialLsatScore: async () => {
      scoreUpserted = true
      return {
        id: 'score-1',
        user_id: 'user-1',
        test_label: 'Starting score',
        test_date: null,
        scaled_score: 155,
        sort_order: 0,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }
    },
  })
  const service = createUsersService({ repository, lawHub: null })
  const out = await service.saveOnboarding('user-1', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    phone: ' +1 555 123 4567 ',
    username: 'ada',
    plannedLsatWindow: '3_6_months',
    goalScore: '170',
    startingScore: '155',
    studyDays: ['monday'],
    studyHoursLabel: '1-2 hours/day',
    wantsLessons: true,
  })
  assertEquals(out.profile.full_name, 'Ada Lovelace')
  assertEquals(out.profile.first_name, 'Ada')
  assertEquals(out.profile.last_name, 'Lovelace')
  assertEquals(out.profile.phone, '+1 555 123 4567')
  assertEquals(savedPhone, '+1 555 123 4567')
  assertEquals(out.profile.is_first_time_login, false)
  assertEquals(out.preferences.goalScore, 170)
  assertEquals(out.preferences.startingScore, 155)
  assertEquals(scoreUpserted, true)
  assertEquals(firstLoginCleared, true)
})

Deno.test('saveOnboarding rejects invalid phone numbers', async () => {
  const service = createUsersService({ repository: mockRepo(), lawHub: null })
  await assertRejects(
    () =>
      service.saveOnboarding('user-1', {
        firstName: 'Ada',
        lastName: 'Lovelace',
        phone: 'aaa1133',
      }),
    Error,
    'Phone number cannot include letters',
  )
})

Deno.test('saveOnboarding rejects missing phone numbers', async () => {
  const service = createUsersService({ repository: mockRepo(), lawHub: null })
  await assertRejects(
    () =>
      service.saveOnboarding('user-1', {
        firstName: 'Ada',
        lastName: 'Lovelace',
      }),
    Error,
    'Phone is required',
  )
  await assertRejects(
    () =>
      service.saveOnboarding('user-1', {
        firstName: 'Ada',
        lastName: 'Lovelace',
        phone: '   ',
      }),
    Error,
    'Phone is required',
  )
})

Deno.test('createUsersService.getEntitlementState returns PAYMENT_REQUIRED without billing access', async () => {
  await withStripeTestEnv(async () => {
    const repository = mockRepo({
      getProfileById: async (id) => ({
        id,
        email: 'student@example.com',
        full_name: 'Student',
        role: 'student',
        student_coaching_id: null,
        stripe_customer_id: null,
        prep_plus_source: null,
        is_first_time_login: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
      hasActiveSubscription: async () => false,
    })
    const service = createUsersService({ repository })
    const entitlement = await service.getEntitlementState('user-1')
    assertEquals(entitlement.hasActiveCore, false)
    assertEquals(entitlement.accessState, 'PAYMENT_REQUIRED')
  })
})

Deno.test('createUsersService.getEntitlementState returns PAYMENT_REQUIRED for existing_lsac without subscription', async () => {
  await withStripeTestEnv(async () => {
    const repository = mockRepo({
      getProfileById: async (id) => ({
        id,
        email: 'student@example.com',
        full_name: 'Student',
        role: 'student',
        student_coaching_id: 'coach-1',
        stripe_customer_id: null,
        prep_plus_source: 'existing_lsac',
        is_first_time_login: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
      getLatestStudentSnapshotByUserId: async () => ({
        student_coaching_id: 'coach-1',
        linked: true,
        subscription_type: 'LawHub Advantage',
        fetched_at: '2026-01-02T00:00:00Z',
      }),
      hasActiveSubscription: async () => false,
    })
    const service = createUsersService({ repository })
    const entitlement = await service.getEntitlementState('user-1')
    assertEquals(entitlement.hasActiveCore, false)
    assertEquals(entitlement.accessState, 'PAYMENT_REQUIRED')
  })
})

Deno.test('createUsersService.getEntitlementState grants FULL_ACCESS when link wall is disabled', async () => {
  const previous = Deno.env.get('LSAC_REQUIRE_LINK_WALL')
  Deno.env.delete('LSAC_REQUIRE_LINK_WALL')
  try {
    const repository = mockRepo({
      getProfileById: async (id) => ({
        id,
        email: 'student@example.com',
        full_name: 'Student',
        role: 'student',
        student_coaching_id: 'coach-1',
        is_first_time_login: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
      getLatestStudentSnapshotByUserId: async () => ({
        student_coaching_id: 'coach-1',
        linked: false,
        subscription_type: 'LawHub Advantage',
        fetched_at: '2026-01-02T00:00:00Z',
      }),
    })
    const service = createUsersService({ repository })
    const entitlement = await service.getEntitlementState('user-1')
    assertEquals(entitlement.isLsacEligible, false)
    assertEquals(entitlement.accessState, 'FULL_ACCESS')
  } finally {
    if (previous === undefined) Deno.env.delete('LSAC_REQUIRE_LINK_WALL')
    else Deno.env.set('LSAC_REQUIRE_LINK_WALL', previous)
  }
})

Deno.test('createUsersService.getEntitlementState returns LSAC_REQUIRED when coach link pending', async () => {
  const previous = Deno.env.get('LSAC_REQUIRE_LINK_WALL')
  Deno.env.set('LSAC_REQUIRE_LINK_WALL', 'true')
  try {
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'student@example.com',
      full_name: 'Student',
      role: 'student',
      student_coaching_id: 'coach-1',
      is_first_time_login: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    getLatestStudentSnapshotByUserId: async () => ({
      student_coaching_id: 'coach-1',
      linked: false,
      subscription_type: 'LawHub Advantage',
      fetched_at: '2026-01-02T00:00:00Z',
    }),
  })
  const service = createUsersService({ repository })
  const entitlement = await service.getEntitlementState('user-1')
  assertEquals(entitlement.isLsacLinked, true)
  assertEquals(entitlement.isLsacEligible, false)
  assertEquals(entitlement.accessState, 'LSAC_REQUIRED')
  } finally {
    if (previous === undefined) Deno.env.delete('LSAC_REQUIRE_LINK_WALL')
    else Deno.env.set('LSAC_REQUIRE_LINK_WALL', previous)
  }
})

Deno.test('createUsersService.getEntitlementState returns FULL_ACCESS with active sub and linked coach', async () => {
  await withStripeTestEnv(async () => {
    const repository = mockRepo({
      getProfileById: async (id) => ({
        id,
        email: 'student@example.com',
        full_name: 'Student',
        role: 'student',
        student_coaching_id: 'coach-1',
        is_first_time_login: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
      getLatestStudentSnapshotByUserId: async () => ({
        student_coaching_id: 'coach-1',
        linked: true,
        subscription_type: 'LawHub Advantage',
        fetched_at: '2026-01-02T00:00:00Z',
      }),
      hasActiveSubscription: async () => true,
    })
    const service = createUsersService({ repository })
    const entitlement = await service.getEntitlementState('user-1')
    assertEquals(entitlement.hasActiveCore, true)
    assertEquals(entitlement.isLsacEligible, true)
    assertEquals(entitlement.accessState, 'FULL_ACCESS')
  })
})

Deno.test('createUsersService.linkLawHubWithExistingPrepPlus sets existing_lsac source', async () => {
  let sourceSet = false
  const lawHub = {
    async getStudentsByEmail() {
      return [{ studentCoachingId: 'coach-1', linked: true, subscriptionType: 'PrepPlus' }]
    },
    async addOrInviteStudent() {
      throw new Error('should not invite')
    },
    async getStudentByCoachingId() {
      return { studentCoachingId: 'coach-1', linked: true, subscriptionType: 'PrepPlus' }
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent() {
      throw new Error('not used')
    },
    async getTestInstances() {
      throw new Error('not used')
    },
    async logContentAccess() {
      throw new Error('not used')
    },
    async ensureToken() {},
  } as unknown as LawHubClient

  const repository = mockRepo({
    setPrepPlusSource: async (_userId, source) => {
      sourceSet = true
      assertEquals(source, 'existing_lsac')
    },
    hasActiveSubscription: async () => true,
    getProfileById: async (id) => ({
      id,
      email: 'student@example.com',
      full_name: 'Student',
      role: 'student',
      student_coaching_id: 'coach-1',
      stripe_customer_id: null,
      prep_plus_source: 'existing_lsac',
      is_first_time_login: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
  })

  const service = createUsersService({ repository, lawHub: withEmailLookup(lawHub) })
  await service.linkLawHubWithExistingPrepPlus('u-1', 'student@example.com', {
    firstName: 'A',
    lastName: 'B',
  })
  assertEquals(sourceSet, true)
})

Deno.test('createUsersService.linkLawHubWithExistingPrepPlus rejects without subscription', async () => {
  await withStripeTestEnv(async () => {
    const repository = mockRepo({
      hasActiveSubscription: async () => false,
    })
    const service = createUsersService({ repository, lawHub: null })
    await assertRejects(
      () =>
        service.linkLawHubWithExistingPrepPlus('u-1', 'student@example.com', {
          firstName: 'A',
          lastName: 'B',
        }),
      Error,
      'Active subscription required',
    )
  })
})

Deno.test('createUsersService.linkLawHubWithVendorPrepPlus rejects without subscription', async () => {
  await withStripeTestEnv(async () => {
    const repository = mockRepo({
      hasActiveSubscription: async () => false,
    })
    const service = createUsersService({ repository, lawHub: null })
    await assertRejects(
      () =>
        service.linkLawHubWithVendorPrepPlus('u-1', 'student@example.com', {
          firstName: 'A',
          lastName: 'B',
        }),
      Error,
      'Active subscription required',
    )
  })
})

Deno.test('getStudyContext returns preferences and scores', async () => {
  const repository = mockRepo({
    getStudyPreferencesByUserId: async () => ({
      user_id: 'user-1',
      username: 'ada',
      planned_lsat_window: '3_6_months',
      planned_lsat_date: null,
      law_school_cycle: '2027',
      goal_score: 170,
      starting_score: 155,
      study_days: [],
      study_hours_label: null,
      wants_lessons: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    listOfficialLsatScores: async () => [
      {
        id: 'score-1',
        user_id: 'user-1',
        test_label: 'June 2025',
        test_date: '2025-06-01',
        scaled_score: 159,
        sort_order: 1,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ],
  })
  const service = createUsersService({ repository, lawHub: null })
  const ctx = await service.getStudyContext('user-1')
  assertEquals(ctx.preferences?.lawSchoolCycle, '2027')
  assertEquals(ctx.officialScores.length, 1)
  assertEquals(ctx.officialScores[0]?.scaledScore, 159)
})

Deno.test('upsertOfficialScore requires non-empty label', async () => {
  const service = createUsersService({ repository: mockRepo(), lawHub: null })
  await assertRejects(
    () => service.upsertOfficialScore('user-1', { testLabel: '  ' }),
    Error,
    'testLabel is required',
  )
})

Deno.test('autoInviteLawHubAfterCheckout invites vendor path when includeLawHub is true', async () => {
  let vendorFlag: boolean | null = null
  const lawHub = {
    async ensureToken() {},
    async getStudentsByEmail() {
      return []
    },
    async getStudentByCoachingId(coachingId: string) {
      return {
        studentCoachingId: coachingId,
        emailAddress: 'buyer@example.com',
        firstName: 'Buyer',
        lastName: 'Name',
        linked: false,
        subscriptionType: 'PrepPlus',
      }
    },
    async addOrInviteStudent(input: {
      isPrepPlusIncludedFromVendor: boolean
    }) {
      vendorFlag = input.isPrepPlusIncludedFromVendor
      return {
        studentCoachingId: 'coach-new',
        emailAddress: 'buyer@example.com',
        firstName: 'Buyer',
        lastName: 'Name',
        linked: false,
      }
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent() {
      throw new Error('not used')
    },
    async getTestInstances() {
      throw new Error('not used')
    },
    async logContentAccess() {
      throw new Error('not used')
    },
  } as unknown as LawHubClient

  await withStripeTestEnv(async () => {
    const repository = mockRepo({
      hasActiveSubscription: async () => true,
      getProfileById: async (id) => ({
        id,
        email: 'buyer@example.com',
        full_name: 'Buyer Name',
        role: 'student',
        student_coaching_id: null,
        stripe_customer_id: null,
        prep_plus_source: null,
        is_first_time_login: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
    })
    const service = createUsersService({ repository, lawHub: withEmailLookup(lawHub) })
    const result = await service.autoInviteLawHubAfterCheckout({
      userId: 'u-1',
      email: 'buyer@example.com',
      includeLawHub: true,
    })
    assertEquals(result.invited, true)
    assertEquals(vendorFlag, true)
  })
})

Deno.test('autoInviteLawHubAfterCheckout uses existing LSAC path when includeLawHub is false', async () => {
  let vendorFlag: boolean | null = null
  let sourceSet = false
  const lawHub = {
    async ensureToken() {},
    async getStudentsByEmail() {
      return []
    },
    async getStudentByCoachingId(coachingId: string) {
      return {
        studentCoachingId: coachingId,
        emailAddress: 'buyer@example.com',
        firstName: 'Buyer',
        lastName: 'Name',
        linked: false,
        subscriptionType: 'PrepPlus',
      }
    },
    async addOrInviteStudent(input: {
      isPrepPlusIncludedFromVendor: boolean
    }) {
      vendorFlag = input.isPrepPlusIncludedFromVendor
      return {
        studentCoachingId: 'coach-new',
        emailAddress: 'buyer@example.com',
        firstName: 'Buyer',
        lastName: 'Name',
        linked: false,
      }
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent() {
      throw new Error('not used')
    },
    async getTestInstances() {
      throw new Error('not used')
    },
    async logContentAccess() {
      throw new Error('not used')
    },
  } as unknown as LawHubClient

  await withStripeTestEnv(async () => {
    const repository = mockRepo({
      hasActiveSubscription: async () => true,
      setPrepPlusSource: async (_userId, source) => {
        sourceSet = true
        assertEquals(source, 'existing_lsac')
      },
      getProfileById: async (id) => ({
        id,
        email: 'buyer@example.com',
        full_name: 'Buyer Name',
        role: 'student',
        student_coaching_id: null,
        stripe_customer_id: null,
        prep_plus_source: null,
        is_first_time_login: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
    })
    const service = createUsersService({ repository, lawHub: withEmailLookup(lawHub) })
    const result = await service.autoInviteLawHubAfterCheckout({
      userId: 'u-1',
      email: 'buyer@example.com',
      includeLawHub: false,
    })
    assertEquals(result.invited, true)
    assertEquals(vendorFlag, false)
    assertEquals(sourceSet, true)
  })
})

Deno.test('autoInviteLawHubAfterCheckout skips when coach already linked', async () => {
  let invited = false
  const lawHub = {
    async ensureToken() {},
    async addOrInviteStudent() {
      invited = true
      return {}
    },
  } as unknown as LawHubClient

  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'buyer@example.com',
      full_name: 'Buyer Name',
      role: 'student',
      student_coaching_id: 'coach-existing',
      stripe_customer_id: null,
      prep_plus_source: null,
      is_first_time_login: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    getLatestStudentSnapshotByUserId: async () => ({
      student_coaching_id: 'coach-existing',
      linked: true,
      subscription_type: 'PrepPlus',
      fetched_at: '2026-01-02T00:00:00Z',
    }),
  })
  const service = createUsersService({ repository, lawHub: withEmailLookup(lawHub) })
  const result = await service.autoInviteLawHubAfterCheckout({
    userId: 'u-1',
    email: 'buyer@example.com',
    includeLawHub: true,
  })
  assertEquals(result.invited, false)
  assertEquals(result.reason, 'already_linked')
  assertEquals(invited, false)
})

Deno.test('autoInviteLawHubAfterCheckout re-invites when coaching id exists but not linked', async () => {
  let invited = false
  const lawHub = {
    async ensureToken() {},
    async getStudentsByEmail() {
      return [{
        studentCoachingId: 'coach-existing',
        emailAddress: 'buyer@example.com',
        firstName: 'Buyer',
        lastName: 'Name',
        linked: false,
      }]
    },
    async getStudentByCoachingId(coachingId: string) {
      return {
        studentCoachingId: coachingId,
        emailAddress: 'buyer@example.com',
        firstName: 'Buyer',
        lastName: 'Name',
        linked: false,
      }
    },
    async addOrInviteStudent() {
      invited = true
      return {
        studentCoachingId: 'coach-existing',
        emailAddress: 'buyer@example.com',
        firstName: 'Buyer',
        lastName: 'Name',
        linked: false,
      }
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent() {
      throw new Error('not used')
    },
    async getTestInstances() {
      throw new Error('not used')
    },
    async logContentAccess() {
      throw new Error('not used')
    },
  } as unknown as LawHubClient

  await withStripeTestEnv(async () => {
    const repository = mockRepo({
      hasActiveSubscription: async () => true,
      getProfileById: async (id) => ({
        id,
        email: 'buyer@example.com',
        full_name: 'Buyer Name',
        role: 'student',
        student_coaching_id: 'coach-existing',
        stripe_customer_id: null,
        prep_plus_source: null,
        is_first_time_login: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
      getLatestStudentSnapshotByUserId: async () => ({
        student_coaching_id: 'coach-existing',
        linked: false,
        subscription_type: 'PrepPlus',
        fetched_at: '2026-01-02T00:00:00Z',
      }),
    })
    const service = createUsersService({ repository, lawHub: withEmailLookup(lawHub) })
    const result = await service.autoInviteLawHubAfterCheckout({
      userId: 'u-1',
      email: 'buyer@example.com',
      includeLawHub: true,
    })
    assertEquals(result.invited, true)
    assertEquals(invited, true)
  })
})

Deno.test('linkLawHubWithVendorPrepPlus POSTs when existing LawHub student is unlinked', async () => {
  let invited = false
  const lawHub = {
    async ensureToken() {},
    async getStudentsByEmail() {
      return [{
        studentCoachingId: 'coach-1',
        emailAddress: 'student@example.com',
        firstName: 'Student',
        lastName: 'One',
        linked: false,
      }]
    },
    async addOrInviteStudent() {
      invited = true
      return {
        studentCoachingId: 'coach-1',
        emailAddress: 'student@example.com',
        linked: false,
      }
    },
    async getStudentByCoachingId(coachingId: string) {
      return { studentCoachingId: coachingId, linked: false }
    },
    async listVendorStudents() {
      throw new Error('not used')
    },
    async upgradeStudent() {
      throw new Error('not used')
    },
    async getTestInstances() {
      throw new Error('not used')
    },
    async logContentAccess() {
      throw new Error('not used')
    },
  } as unknown as LawHubClient

  await withStripeTestEnv(async () => {
    const service = createUsersService({
      repository: mockRepo({
        hasActiveSubscription: async () => true,
        getProfileById: async (id) => ({
          id,
          email: 'student@example.com',
          full_name: 'Student One',
          role: 'student',
          student_coaching_id: 'coach-1',
          stripe_customer_id: null,
          prep_plus_source: null,
          is_first_time_login: false,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        }),
        upsertProfile: async (row) => ({
          id: row.id,
          email: row.email,
          full_name: row.full_name,
          role: 'student',
          student_coaching_id: row.student_coaching_id,
          stripe_customer_id: null,
          prep_plus_source: null,
          is_first_time_login: false,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        }),
      }),
      lawHub: withEmailLookup(lawHub),
    })
    await service.linkLawHubWithVendorPrepPlus('u-1', 'student@example.com', {
      firstName: 'Student',
      lastName: 'One',
    })
    assertEquals(invited, true)
  })
})

Deno.test('autoInviteLawHubAfterCheckout skips without throwing when name is missing', async () => {
  let invited = false
  let inviteOutcome: string | null = null
  const lawHub = {
    async ensureToken() {},
    async addOrInviteStudent() {
      invited = true
      return {}
    },
  } as unknown as LawHubClient

  await withStripeTestEnv(async () => {
    const repository = mockRepo({
      hasActiveSubscription: async () => true,
      setLawHubInviteOutcome: async (_userId, outcome) => {
        inviteOutcome = outcome.status
      },
      getProfileById: async (id) => ({
        id,
        email: 'buyer@example.com',
        full_name: null,
        first_name: null,
        last_name: null,
        role: 'student',
        student_coaching_id: null,
        stripe_customer_id: null,
        prep_plus_source: null,
        lawhub_invite_status: null,
        lawhub_invite_last_error: null,
        lawhub_invited_at: null,
        is_first_time_login: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
    })
    const service = createUsersService({ repository, lawHub: withEmailLookup(lawHub) })
    const result = await service.autoInviteLawHubAfterCheckout({
      userId: 'u-1',
      email: 'buyer@example.com',
      includeLawHub: true,
      customerName: null,
    })
    assertEquals(result.invited, false)
    assertEquals(result.reason, 'no_name')
    assertEquals(invited, false)
    assertEquals(inviteOutcome, 'failed')
  })
})

Deno.test('mergeSignupAttribution prefers cookie over metadata', () => {
  const merged = mergeSignupAttribution(
    { gclid: 'cookie-gclid', utm_source: 'google' },
    { gclid: 'meta-gclid', fbclid: 'fb-1' },
  )
  assertEquals(merged?.gclid, 'cookie-gclid')
  assertEquals(merged?.fbclid, 'fb-1')
  assertEquals(merged?.utm_source, 'google')
})

Deno.test('mergeSignupAttribution keeps metadata landing when cookie is auth callback', () => {
  const merged = mergeSignupAttribution(
    {
      fbp: 'fb.1.cookie',
      landing_page:
        'https://app.betterlsat.com/auth/callback?token_hash=abc&type=signup',
    },
    {
      fbp: 'fb.1.meta',
      landing_page: 'https://app.betterlsat.com/intent',
      utm_source: 'meta',
    },
  )
  assertEquals(merged?.landing_page, 'https://app.betterlsat.com/intent')
  assertEquals(merged?.utm_source, 'meta')
  assertEquals(merged?.fbp, 'fb.1.cookie')
})

Deno.test('resolveSignupCheckoutPlan prefers body over metadata and defaults to free', () => {
  assertEquals(resolveSignupCheckoutPlan('monthly', 'free'), 'monthly')
  assertEquals(resolveSignupCheckoutPlan(null, 'three_month'), 'three_month')
  assertEquals(resolveSignupCheckoutPlan('bogus', null), 'free')
  assertEquals(resolveSignupCheckoutPlan(null, null), 'free')
})

Deno.test('isSignupConversionEligible accepts recent created_at', () => {
  const now = Date.parse('2026-10-17T12:00:00Z')
  assertEquals(
    isSignupConversionEligible({
      authCreatedAt: '2026-10-17T11:59:00Z',
      isFirstTimeLogin: false,
      nowMs: now,
    }),
    true,
  )
  assertEquals(
    isSignupConversionEligible({
      authCreatedAt: '2026-10-17T11:50:00Z',
      isFirstTimeLogin: false,
      nowMs: now,
    }),
    false,
  )
  assertEquals(
    isSignupConversionEligible({
      authCreatedAt: '2026-10-17T11:50:00Z',
      isFirstTimeLogin: true,
      nowMs: now,
    }),
    true,
  )
})

Deno.test('trackSignupConversion claims once and returns eventId', async () => {
  let claimed = false
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: null,
      full_name: null,
      first_name: null,
      last_name: null,
      phone: null,
      avatar_url: null,
      role: 'student',
      student_coaching_id: null,
      stripe_customer_id: null,
      prep_plus_source: null,
      lawhub_invite_status: null,
      lawhub_invite_last_error: null,
      lawhub_invited_at: null,
      is_first_time_login: true,
      signup_conversion_tracked_at: null,
      signup_attribution: null,
      created_at: '2026-10-17T00:00:00Z',
      updated_at: '2026-10-17T00:00:00Z',
    }),
    claimSignupConversion: async (input) => {
      claimed = true
      return {
        // Simulate PostgREST reformatting Z → +00:00 (must not look like a lost race).
        profile: {
          id: input.userId,
          email: input.email,
          full_name: null,
          first_name: null,
          last_name: null,
          phone: null,
          avatar_url: null,
          role: 'student',
          student_coaching_id: null,
          stripe_customer_id: null,
          prep_plus_source: null,
          lawhub_invite_status: null,
          lawhub_invite_last_error: null,
          lawhub_invited_at: null,
          is_first_time_login: true,
          signup_conversion_tracked_at: input.trackedAt.replace(/Z$/, '+00:00'),
          signup_attribution: input.attribution,
          created_at: '2026-10-17T00:00:00Z',
          updated_at: input.trackedAt,
        },
        won: true,
      }
    },
  })
  let slackCalled = false
  let slackIntent = ''
  let slackLocation: { country?: string | null; region?: string | null; city?: string | null } | null =
    null
  let slackLanding = ''
  const service = createUsersService({
    repository,
    lawHub: null,
    notifySlackSignup: async (input) => {
      slackCalled = true
      slackIntent = input.intent ?? ''
      slackLocation = input.location ?? null
      slackLanding = input.landingPage ?? ''
      return true
    },
  })
  const out = await service.trackSignupConversion({
    userId: 'user-new',
    email: 'new@example.com',
    attribution: {
      gclid: 'g-1',
      landing_page: 'https://app.betterlsat.com/signup?utm_source=ads',
      utm_source: 'ads',
    },
    userMetadataAttribution: { fbclid: 'f-1' },
    checkoutPlan: 'monthly',
    signupLocation: {
      country: 'US',
      region: 'NY',
      city: 'New York',
      source: 'ip_lookup',
    },
    provider: 'google',
    authCreatedAt: new Date().toISOString(),
  })
  assertEquals(claimed, true)
  assertEquals(out.tracked, true)
  assertEquals(out.eventId, 'signup:user-new')
  assertEquals(out.email, 'new@example.com')
  assertEquals(out.attribution?.gclid, 'g-1')
  assertEquals(out.attribution?.fbclid, 'f-1')
  assertEquals(out.attribution?.checkout_plan, 'monthly')
  assertEquals(out.attribution?.country, 'US')
  assertEquals(out.attribution?.signup_location, {
    country: 'US',
    region: 'NY',
    city: 'New York',
  })
  assertEquals(slackCalled, true)
  assertEquals(slackIntent, 'Paid (monthly)')
  assertEquals(slackLocation, {
    country: 'US',
    region: 'NY',
    city: 'New York',
    source: 'none',
  })
  assertEquals(slackLanding, 'https://app.betterlsat.com/signup?utm_source=ads')
})

Deno.test('trackSignupConversion Slack location is unknown when geo missing', async () => {
  let slackLocation: { country?: string | null; region?: string | null; city?: string | null } | null |
    undefined = undefined
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: null,
      full_name: null,
      first_name: null,
      last_name: null,
      phone: null,
      avatar_url: null,
      role: 'student',
      student_coaching_id: null,
      stripe_customer_id: null,
      prep_plus_source: null,
      lawhub_invite_status: null,
      lawhub_invite_last_error: null,
      lawhub_invited_at: null,
      is_first_time_login: true,
      signup_conversion_tracked_at: null,
      signup_attribution: null,
      created_at: '2026-10-17T00:00:00Z',
      updated_at: '2026-10-17T00:00:00Z',
    }),
    claimSignupConversion: async (input) => ({
      profile: {
        id: input.userId,
        email: input.email,
        full_name: null,
        first_name: null,
        last_name: null,
        phone: null,
        avatar_url: null,
        role: 'student',
        student_coaching_id: null,
        stripe_customer_id: null,
        prep_plus_source: null,
        lawhub_invite_status: null,
        lawhub_invite_last_error: null,
        lawhub_invited_at: null,
        is_first_time_login: true,
        signup_conversion_tracked_at: input.trackedAt,
        signup_attribution: input.attribution,
        created_at: '2026-10-17T00:00:00Z',
        updated_at: input.trackedAt,
      },
      won: true,
    }),
  })
  const service = createUsersService({
    repository,
    lawHub: null,
    notifySlackSignup: async (input) => {
      slackLocation = input.location ?? null
      return true
    },
  })
  const out = await service.trackSignupConversion({
    userId: 'user-no-geo',
    email: 'nogeo@example.com',
    signupLocation: { country: null, region: null, city: null, source: 'none' },
    authCreatedAt: new Date().toISOString(),
  })
  assertEquals(out.tracked, true)
  assertEquals(out.attribution?.signup_location, undefined)
  assertEquals(slackLocation, null)
})

Deno.test('trackSignupConversion does not Slack when alreadyTracked', async () => {
  let slackCalled = false
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'old@example.com',
      full_name: null,
      first_name: null,
      last_name: null,
      phone: null,
      avatar_url: null,
      role: 'student',
      student_coaching_id: null,
      stripe_customer_id: null,
      prep_plus_source: null,
      lawhub_invite_status: null,
      lawhub_invite_last_error: null,
      lawhub_invited_at: null,
      is_first_time_login: false,
      signup_conversion_tracked_at: '2026-01-01T00:00:00Z',
      signup_attribution: { utm_source: 'ads' },
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
  })
  const service = createUsersService({
    repository,
    lawHub: null,
    notifySlackSignup: async () => {
      slackCalled = true
      return true
    },
  })
  const out = await service.trackSignupConversion({
    userId: 'user-old',
    email: 'old@example.com',
  })
  assertEquals(out.tracked, false)
  assertEquals(out.alreadyTracked, true)
  assertEquals(slackCalled, false)
})

Deno.test('trackSignupConversion continues when Slack throws', async () => {
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: null,
      full_name: null,
      first_name: null,
      last_name: null,
      phone: null,
      avatar_url: null,
      role: 'student',
      student_coaching_id: null,
      stripe_customer_id: null,
      prep_plus_source: null,
      lawhub_invite_status: null,
      lawhub_invite_last_error: null,
      lawhub_invited_at: null,
      is_first_time_login: true,
      signup_conversion_tracked_at: null,
      signup_attribution: null,
      created_at: '2026-10-17T00:00:00Z',
      updated_at: '2026-10-17T00:00:00Z',
    }),
    claimSignupConversion: async (input) => ({
      profile: {
        id: input.userId,
        email: input.email,
        full_name: null,
        first_name: null,
        last_name: null,
        phone: null,
        avatar_url: null,
        role: 'student',
        student_coaching_id: null,
        stripe_customer_id: null,
        prep_plus_source: null,
        lawhub_invite_status: null,
        lawhub_invite_last_error: null,
        lawhub_invited_at: null,
        is_first_time_login: true,
        signup_conversion_tracked_at: input.trackedAt.replace(/Z$/, '+00:00'),
        signup_attribution: input.attribution,
        created_at: '2026-10-17T00:00:00Z',
        updated_at: input.trackedAt,
      },
      won: true,
    }),
  })
  const service = createUsersService({
    repository,
    lawHub: null,
    notifySlackSignup: async () => {
      throw new Error('slack down')
    },
  })
  const out = await service.trackSignupConversion({
    userId: 'user-slack-fail',
    email: 's@example.com',
    authCreatedAt: new Date().toISOString(),
  })
  assertEquals(out.tracked, true)
  assertEquals(out.attribution?.checkout_plan, 'free')
})

Deno.test('trackSignupConversion returns alreadyTracked when claimed', async () => {
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'old@example.com',
      full_name: null,
      first_name: null,
      last_name: null,
      phone: null,
      avatar_url: null,
      role: 'student',
      student_coaching_id: null,
      stripe_customer_id: null,
      prep_plus_source: null,
      lawhub_invite_status: null,
      lawhub_invite_last_error: null,
      lawhub_invited_at: null,
      is_first_time_login: false,
      signup_conversion_tracked_at: '2026-01-01T00:00:00Z',
      signup_attribution: { utm_source: 'ads' },
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
  })
  const service = createUsersService({ repository, lawHub: null })
  const out = await service.trackSignupConversion({
    userId: 'user-old',
    email: 'old@example.com',
  })
  assertEquals(out.tracked, false)
  assertEquals(out.alreadyTracked, true)
  assertEquals(out.attribution?.utm_source, 'ads')
})

Deno.test('trackSignupConversion returns ineligible for returning users', async () => {
  const repository = mockRepo({
    getProfileById: async (id) => ({
      id,
      email: 'return@example.com',
      full_name: null,
      first_name: null,
      last_name: null,
      phone: null,
      avatar_url: null,
      role: 'student',
      student_coaching_id: null,
      stripe_customer_id: null,
      prep_plus_source: null,
      lawhub_invite_status: null,
      lawhub_invite_last_error: null,
      lawhub_invited_at: null,
      is_first_time_login: false,
      signup_conversion_tracked_at: null,
      signup_attribution: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }),
    getAuthUserCreatedAt: async () => '2026-01-01T00:00:00Z',
  })
  const service = createUsersService({ repository, lawHub: null })
  const out = await service.trackSignupConversion({
    userId: 'user-return',
    email: 'return@example.com',
    authCreatedAt: '2026-01-01T00:00:00Z',
  })
  assertEquals(out.tracked, false)
  assertEquals(out.ineligible, true)
})
