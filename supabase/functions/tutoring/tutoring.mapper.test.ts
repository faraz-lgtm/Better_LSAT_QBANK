import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  ameliaBookingDateTimeToIso,
  ameliaLocalDateTimeToIso,
  buildTranscriptSegments,
  findTranscriptTimeForPhrase,
  mapFreeStrategyCallDto,
  mapSessionRowToDto,
  mapTranscriptJsonToViewer,
} from './tutoring.mapper.ts'
import type { TutoringSessionRow } from './tutoring.repository.ts'

Deno.test('ameliaBookingDateTimeToIso treats Amelia bookingStart as Toronto wall time', () => {
  // Dec 11 8:00 PM America/Toronto (EST) = Dec 12 01:00 UTC = Dec 12 6:00 AM Asia/Karachi.
  // Zoom meeting 87936466519 start_time was 2026-12-12T01:00:00Z for Amelia "2026-12-11 20:00".
  assertEquals(ameliaBookingDateTimeToIso('2026-12-11 20:00'), '2026-12-12T01:00:00.000Z')
  assertEquals(ameliaBookingDateTimeToIso('2026-12-11 20:00:00'), '2026-12-12T01:00:00.000Z')
})

Deno.test('ameliaLocalDateTimeToIso interprets client wall time in timezone', () => {
  assertEquals(
    ameliaLocalDateTimeToIso('2026-12-08 01:00', 'Asia/Karachi'),
    '2026-12-07T20:00:00.000Z',
  )
})

Deno.test('mapSessionRowToDto shows Karachi wall time for corrected UTC instant', () => {
  const row = {
    id: 's1',
    focus: '15-Minute Free Strategy Call',
    starts_at: '2026-12-12T01:00:00.000Z',
    ends_at: '2026-12-12T01:15:00.000Z',
    timezone: 'Asia/Karachi',
    status: 'scheduled',
    tutor_name: 'Mustafa Siddiqui',
    join_url: 'https://zoom.example/j/1',
    transcript_status: 'none',
    recording_status: 'none',
  } as TutoringSessionRow
  const dto = mapSessionRowToDto(row, new Date('2026-11-30T00:00:00.000Z'))
  assertEquals(dto.whenLabel.includes('6:00 AM'), true)
  assertEquals(dto.whenLabel.includes('Dec 12'), true)
})

Deno.test('mapFreeStrategyCallDto shows Karachi wall time for UTC instant', () => {
  const row = {
    id: 's1',
    focus: '15-Minute Free Strategy Call',
    starts_at: '2026-12-12T01:00:00.000Z',
    ends_at: '2026-12-12T01:15:00.000Z',
    timezone: 'Asia/Karachi',
    status: 'scheduled',
    tutor_name: 'Maya Chen',
    join_url: null,
    transcript_status: 'none',
    recording_status: 'none',
  } as TutoringSessionRow
  const dto = mapFreeStrategyCallDto(row, 'a@b.com', new Date('2026-11-23T00:00:00.000Z'))
  assertEquals(dto.dateLabel.includes('Dec 12'), true)
  assertEquals(dto.timeLabel.startsWith('6:00 AM'), true)
})

Deno.test('findTranscriptTimeForPhrase matches keyword-rich lines', () => {
  const lines = [
    { time: '00:10', text: 'Hello everyone' },
    { time: '02:15', text: 'Lets cover negation test carefully' },
    { time: '05:00', text: 'Wrap up homework drills' },
  ]
  assertEquals(findTranscriptTimeForPhrase(lines, 'Negation test'), '02:15')
})

Deno.test('buildTranscriptSegments adds topic tags and Actions needed from Zoom summary', () => {
  const lines = [
    { time: '00:20', text: 'Talking about rescheduling appointments on the website' },
    { time: '03:40', text: 'Please review the notification settings afterward' },
  ]
  const segments = buildTranscriptSegments(lines, {
    summary_details: [{ label: 'Meeting Rescheduling Discussion' }],
    next_steps: ['Sarah: Review the webhook/notification settings'],
  })
  assertEquals(segments.length, 2)
  assertEquals(segments[0]?.kind, 'topic')
  assertEquals(segments[0]?.label, 'Meeting Rescheduling Discussion')
  assertEquals(segments[1]?.label, 'Actions needed')
  assertEquals(segments[1]?.kind, 'action')
  assertEquals(segments[1]?.time, '03:40')
})

Deno.test('mapTranscriptJsonToViewer falls back to Session when summary is empty', () => {
  const mapped = mapTranscriptJsonToViewer({
    sessionId: 's1',
    title: 'Strategy Call',
    metaLabel: 'Today',
    lines: [{ id: 'line-1', speaker: 'tutor', name: 'A', initials: 'A', time: '00:41', text: 'Hi' }],
    takeaways: [],
    summaryJson: null,
    durationSeconds: 40,
  })
  assertEquals(mapped.segments, [{ id: 'seg-1', time: '00:41', label: 'Session', kind: 'topic' }])
  assertEquals(mapped.totalTime, '00:40')
})
