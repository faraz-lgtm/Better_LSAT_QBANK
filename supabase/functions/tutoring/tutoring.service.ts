import type { AmeliaClient } from '../_shared/amelia-client.ts'
import type { AmeliaEnv } from '../_shared/amelia-env.ts'
import { createZoomClient } from '../_shared/zoom-client.ts'
import { parseZoomEnv } from '../_shared/zoom-env.ts'
import {
  AMELIA_SITE_TIME_ZONE,
  ameliaBookingDateTimeToIso,
  ameliaLocalDateTimeToIso,
  mapFreeStrategyCallDto,
  mapSessionRowToDto,
  mapTodoRowToDto,
  mapTranscriptJsonToViewer,
} from './tutoring.mapper.ts'
import type { TutoringRepository } from './tutoring.repository.ts'
import { createZoomWebhookService } from './zoom-webhook.service.ts'

function splitName(fullName: string | null | undefined, email: string): {
  firstName: string
  lastName: string
} {
  const trimmed = fullName?.trim() ?? ''
  if (!trimmed) {
    const local = email.split('@')[0] || 'Student'
    return { firstName: local, lastName: 'Student' }
  }
  const parts = trimmed.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return { firstName: parts[0]!, lastName: 'Student' }
  return { firstName: parts[0]!, lastName: parts.slice(1).join(' ') }
}

/** Non-canceled free strategy call (by focus name or default Amelia service id). Prefer upcoming. */
export function pickFreeStrategyCallSession<
  T extends {
    focus: string | null
    amelia_service_id: number | null
    status: string
    starts_at: string
  },
>(rows: T[], defaultServiceId?: number | null, now = new Date()): T | null {
  const candidates = rows.filter((row) => {
    if (row.status === 'canceled') return false
    const focus = row.focus?.toLowerCase() ?? ''
    if (focus.includes('strategy call')) return true
    return defaultServiceId != null && row.amelia_service_id === defaultServiceId
  })
  if (candidates.length === 0) return null
  const nowMs = now.getTime()
  const upcoming = candidates
    .filter((row) => row.status === 'scheduled' && new Date(row.starts_at).getTime() >= nowMs)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  if (upcoming[0]) return upcoming[0]
  return [...candidates].sort((a, b) => b.starts_at.localeCompare(a.starts_at))[0] ?? null
}

export function createTutoringService(deps: {
  repository: TutoringRepository
  ameliaEnv: AmeliaEnv | null
  amelia: AmeliaClient | null
  getAppBaseUrl?: () => string
}) {
  const { repository, ameliaEnv, amelia } = deps

  function requireAmelia(): { env: AmeliaEnv; client: AmeliaClient } {
    if (!ameliaEnv || !amelia) {
      throw new Error('Amelia is not configured on the server (missing AMELIA_* env)')
    }
    return { env: ameliaEnv, client: amelia }
  }

  return {
    async listSlots(input: {
      startDateTime?: string
      endDateTime?: string
      providerId?: number
    }) {
      const { env, client } = requireAmelia()
      const providerIds = input.providerId
        ? [input.providerId]
        : env.defaultProviderId
          ? [env.defaultProviderId]
          : undefined
      const response = await client.getSlots({
        serviceId: env.defaultServiceId,
        persons: 1,
        locationId: env.defaultLocationId,
        providerIds,
        startDateTime: input.startDateTime,
        endDateTime: input.endDateTime,
      })
      return response
    },

    async createBooking(
      userId: string,
      input: {
        bookingStart: string
        providerId?: number
        timeZone?: string
      },
    ) {
      const { env, client } = requireAmelia()
      const existingSessions = await repository.listSessionsForUser(userId)
      if (pickFreeStrategyCallSession(existingSessions, env.defaultServiceId)) {
        throw new Error('Free strategy call can only be booked once')
      }

      const profile = await repository.getProfileAmeliaLink(userId)
      const email = profile?.email?.trim()
      if (!email) throw new Error('Profile email required to book tutoring')

      const name = splitName(
        profile?.full_name ??
          [profile?.first_name, profile?.last_name].filter(Boolean).join(' '),
        email,
      )
      const providerId = input.providerId ?? env.defaultProviderId
      if (!providerId) throw new Error('Amelia providerId required (set AMELIA_DEFAULT_PROVIDER_ID)')

      const timeZone = input.timeZone ?? AMELIA_SITE_TIME_ZONE
      const result = await client.createBooking({
        bookingStart: input.bookingStart,
        serviceId: env.defaultServiceId,
        providerId,
        locationId: env.defaultLocationId,
        timeZone,
        customer: {
          email,
          firstName: name.firstName,
          lastName: name.lastName,
        },
      })

      if (result.customerId) {
        await repository.setAmeliaCustomerId(userId, result.customerId)
      }

      // Amelia returns bookingStart/End as site (Toronto) wall times; client input is wall time in timeZone.
      const startsAt = result.bookingStart
        ? ameliaBookingDateTimeToIso(result.bookingStart)
        : ameliaLocalDateTimeToIso(input.bookingStart, timeZone)
      const endsAt = result.bookingEnd ? ameliaBookingDateTimeToIso(result.bookingEnd) : null

      const session = await repository.upsertSession({
        user_id: userId,
        amelia_booking_id: result.bookingId,
        amelia_appointment_id: result.appointmentId,
        amelia_service_id: result.serviceId ?? env.defaultServiceId,
        amelia_provider_id: result.providerId ?? providerId,
        tutor_name: result.tutorName,
        focus: result.focus,
        starts_at: startsAt,
        ends_at: endsAt,
        timezone: timeZone,
        status: 'scheduled',
        zoom_meeting_id: result.zoomMeetingId,
        join_url: result.joinUrl,
      })

      return mapSessionRowToDto(session)
    },

    async rescheduleBooking(
      userId: string,
      input: { sessionId: string; bookingStart: string; timeZone?: string },
    ) {
      const { client } = requireAmelia()
      const session = await repository.getSessionForUser(userId, input.sessionId)
      if (!session) throw new Error('Session not found')
      if (!session.amelia_booking_id) throw new Error('Session is missing Amelia booking id')

      const timeZone = input.timeZone ?? session.timezone ?? AMELIA_SITE_TIME_ZONE
      const result = await client.rescheduleBooking({
        bookingId: session.amelia_booking_id,
        bookingStart: input.bookingStart,
        timeZone,
      })

      const startsAt = result.bookingStart
        ? ameliaBookingDateTimeToIso(result.bookingStart)
        : ameliaLocalDateTimeToIso(input.bookingStart, timeZone)
      const endsAt = result.bookingEnd
        ? ameliaBookingDateTimeToIso(result.bookingEnd)
        : session.ends_at

      const updated = await repository.upsertSession({
        user_id: userId,
        amelia_booking_id: session.amelia_booking_id,
        amelia_appointment_id: result.appointmentId ?? session.amelia_appointment_id,
        amelia_service_id: result.serviceId ?? session.amelia_service_id,
        amelia_provider_id: result.providerId ?? session.amelia_provider_id,
        tutor_name: result.tutorName ?? session.tutor_name,
        focus: result.focus ?? session.focus,
        starts_at: startsAt,
        ends_at: endsAt,
        timezone: timeZone,
        status: 'scheduled',
        zoom_meeting_id: result.zoomMeetingId ?? session.zoom_meeting_id,
        join_url: result.joinUrl ?? session.join_url,
      })
      return mapSessionRowToDto(updated)
    },

    async cancelBooking(userId: string, sessionId: string) {
      const { client } = requireAmelia()
      const session = await repository.getSessionForUser(userId, sessionId)
      if (!session) throw new Error('Session not found')
      if (session.amelia_booking_id) {
        await client.cancelBooking({ bookingId: session.amelia_booking_id })
      }
      const updated = await repository.updateSessionStatus(session.id, 'canceled')
      return mapSessionRowToDto(updated)
    },

    async listSessions(userId: string) {
      const rows = await repository.listSessionsForUser(userId)
      const now = new Date()
      const defaultServiceId = ameliaEnv?.defaultServiceId ?? null
      const dtos = rows.map((row) => mapSessionRowToDto(row, now))
      const upcoming = dtos
        .filter((s) => s.status === 'scheduled' && new Date(s.startsAt).getTime() >= now.getTime())
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      const past = dtos.filter(
        (s) =>
          s.status === 'completed' ||
          s.status === 'no_show' ||
          (s.status === 'scheduled' && new Date(s.startsAt).getTime() < now.getTime()),
      )
      const packages = await repository.listActivePackages(userId)
      const activePackage = packages[0]
        ? {
            name: packages[0].name ?? 'Tutoring package',
            purchasedLabel: '',
            slots: [] as Array<'completed' | 'scheduled' | 'unscheduled'>,
            completed: Math.max(0, packages[0].slots_total - packages[0].slots_remaining),
            scheduled: upcoming.length,
            notScheduled: packages[0].slots_remaining,
          }
        : null

      const freeRow = pickFreeStrategyCallSession(rows, defaultServiceId, now)
      let freeStrategyCall = null
      if (freeRow) {
        const profile = await repository.getProfileAmeliaLink(userId)
        freeStrategyCall = mapFreeStrategyCallDto(freeRow, profile?.email?.trim() || null, now)
      }

      return {
        hasActivePackage: Boolean(activePackage),
        hasBookedFreeStrategyCall: Boolean(freeRow),
        freeStrategyCall,
        nextSession: upcoming[0] ?? null,
        upcomingSessions: upcoming,
        pastSessions: past.map((s) => ({
          id: s.id,
          dateLabel: s.dateLabel,
          tutorName: s.tutorName,
          focus: s.focus,
          transcriptStatus: s.transcriptStatus,
          recordingStatus: s.recordingStatus,
        })),
        activePackage,
      }
    },

    async getTranscript(userId: string, sessionId: string) {
      const session = await repository.getSessionForUser(userId, sessionId)
      if (!session) throw new Error('Session not found')
      let artifacts = await repository.getArtifacts(sessionId)

      const takeaways = Array.isArray(artifacts?.takeaways) ? artifacts.takeaways : []
      const needsZoomSummary =
        takeaways.length === 0 &&
        Boolean(session.zoom_meeting_id || session.zoom_meeting_uuid) &&
        !artifacts?.summary_json
      if (needsZoomSummary) {
        const zoomEnv = parseZoomEnv()
        if (zoomEnv) {
          const zoomService = createZoomWebhookService({
            repository,
            zoom: createZoomClient({ env: zoomEnv }),
          })
          await zoomService.syncSummaryForSession(session)
          artifacts = await repository.getArtifacts(sessionId)
        }
      }

      let recordingUrl: string | null = null
      if (artifacts?.recording_storage_path) {
        recordingUrl = await repository.createSignedMediaUrl(artifacts.recording_storage_path)
      }
      const title = session.focus?.trim() || 'Tutoring session'
      const metaLabel = mapSessionRowToDto(session).whenLabel
      return mapTranscriptJsonToViewer({
        sessionId: session.id,
        title,
        metaLabel,
        lines: artifacts?.transcript_json ?? [],
        takeaways: artifacts?.takeaways ?? [],
        summaryJson: artifacts?.summary_json ?? null,
        recordingUrl,
        zoomShareUrl: artifacts?.zoom_share_url ?? null,
        durationSeconds: artifacts?.duration_seconds ?? null,
      })
    },

    async listTodos(userId: string, sessionId: string) {
      const session = await repository.getSessionForUser(userId, sessionId)
      if (!session) throw new Error('Session not found')

      // If Zoom summary webhook was missed, pull next_steps before listing todos.
      const artifacts = await repository.getArtifacts(sessionId)
      const takeaways = Array.isArray(artifacts?.takeaways) ? artifacts.takeaways : []
      if (
        takeaways.length === 0 &&
        !artifacts?.summary_json &&
        (session.zoom_meeting_id || session.zoom_meeting_uuid)
      ) {
        const zoomEnv = parseZoomEnv()
        if (zoomEnv) {
          const zoomService = createZoomWebhookService({
            repository,
            zoom: createZoomClient({ env: zoomEnv }),
          })
          await zoomService.syncSummaryForSession(session)
        }
      }

      const rows = await repository.listTodosForSession(userId, sessionId)
      return { sessionId, todos: rows.map(mapTodoRowToDto) }
    },

    async createTodo(
      userId: string,
      input: { sessionId: string; title: string; tag?: string; dueAt?: string | null },
    ) {
      const session = await repository.getSessionForUser(userId, input.sessionId)
      if (!session) throw new Error('Session not found')
      const title = input.title.trim()
      if (!title) throw new Error('title is required')
      const tag =
        typeof input.tag === 'string' && input.tag.trim()
          ? input.tag.trim().slice(0, 64)
          : 'Homework'
      const dueAt =
        typeof input.dueAt === 'string' && input.dueAt.trim()
          ? new Date(input.dueAt).toISOString()
          : null
      if (dueAt && Number.isNaN(Date.parse(dueAt))) {
        throw new Error('dueAt is invalid')
      }
      const row = await repository.createTodo({
        sessionId: session.id,
        userId,
        title,
        tag,
        source: 'user',
        dueAt,
      })
      return mapTodoRowToDto(row)
    },

    async updateTodo(
      userId: string,
      input: {
        todoId: string
        done?: boolean
        title?: string
        tag?: string
        dueAt?: string | null
      },
    ) {
      const existing = await repository.getTodoForUser(userId, input.todoId)
      if (!existing) throw new Error('Todo not found')

      const patch: {
        done?: boolean
        title?: string
        tag?: string
        dueAt?: string | null
      } = {}

      if (typeof input.done === 'boolean') patch.done = input.done

      if (typeof input.title === 'string') {
        const title = input.title.trim()
        if (!title) throw new Error('title is required')
        patch.title = title
      }

      if (typeof input.tag === 'string') {
        const tag = input.tag.trim()
        if (!tag) throw new Error('tag is required')
        patch.tag = tag.slice(0, 64)
      }

      if (input.dueAt !== undefined) {
        if (input.dueAt === null || (typeof input.dueAt === 'string' && !input.dueAt.trim())) {
          patch.dueAt = null
        } else if (typeof input.dueAt === 'string') {
          const dueAt = new Date(input.dueAt).toISOString()
          if (Number.isNaN(Date.parse(dueAt))) throw new Error('dueAt is invalid')
          patch.dueAt = dueAt
        } else {
          throw new Error('dueAt is invalid')
        }
      }

      if (
        patch.done === undefined &&
        patch.title === undefined &&
        patch.tag === undefined &&
        patch.dueAt === undefined
      ) {
        throw new Error('No updates provided')
      }

      const row = await repository.updateTodo(userId, input.todoId, patch)
      return mapTodoRowToDto(row)
    },
  }
}

export type TutoringService = ReturnType<typeof createTutoringService>
