import type { AnalyticsOverview } from "@/lib/api/analytics"

import { formatStudyTime } from "@/features/student/drills/drill-dashboard-mappers"
import {
  findLsacTestWindow,
  formatLsacTestWindowLabel,
  formatLsacTestWindowMeta,
  toIsoDateOnly,
} from "@/lib/lsac-test-window-options"

export type DashboardStatCard = {
  id: string
  value: string
  label: string
  caption: string
  iconSrc: string
}

export type DashboardPerformanceMetric = {
  id: string
  label: string
  value: string
  valueClassName?: string
}

export type DashboardPerformanceOverview = {
  metrics: DashboardPerformanceMetric[]
  practiceTestCount: number
}

function formatStudyHoursCompact(totalMinutes: number): string {
  const minutes = Number.isFinite(totalMinutes) ? Math.max(0, Math.floor(totalMinutes)) : 0
  if (minutes < 60) return formatStudyTime(minutes)
  const hours = Math.floor(minutes / 60)
  return `${hours}h`
}

function formatAvgTimePerQuestion(totalStudyMinutes: number, questionsAnswered: number): string {
  if (!Number.isFinite(totalStudyMinutes) || !Number.isFinite(questionsAnswered) || questionsAnswered <= 0) {
    return "—"
  }
  const totalSeconds = Math.max(0, Math.floor(totalStudyMinutes * 60))
  const avgSeconds = Math.round(totalSeconds / questionsAnswered)
  const minutes = Math.floor(avgSeconds / 60)
  const seconds = avgSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, "0")}`
}

function accuracyCaption(accuracyPct: number | null): string {
  if (accuracyPct == null) return "No drill data yet"
  if (accuracyPct < 70) return "Needs improvement"
  if (accuracyPct < 85) return "On track"
  return "Strong"
}

function studyTimeCaption(totalMinutes: number): string {
  if (totalMinutes < 60) return "Needs improvement"
  if (totalMinutes < 600) return "Building momentum"
  return "All time"
}

export function mapOverviewToDashboardStats(overview: AnalyticsOverview): DashboardStatCard[] {
  return [
    {
      id: "study-time",
      value: formatStudyHoursCompact(overview.totalStudyMinutes),
      label: "Total Study Time",
      caption: studyTimeCaption(overview.totalStudyMinutes),
      iconSrc: "/dashboard/stat-study.svg",
    },
    {
      id: "questions-done",
      value: String(overview.totalQuestionsAnswered),
      label: "Questions Done",
      caption: "Practice + Tests",
      iconSrc: "/dashboard/stat-questions.svg",
    },
    {
      id: "avg-time",
      value: formatAvgTimePerQuestion(overview.totalStudyMinutes, overview.totalQuestionsAnswered),
      label: "Avg Time / Q",
      caption: "Per question",
      iconSrc: "/dashboard/stat-avg-time.svg",
    },
    {
      id: "overall-accuracy",
      value: overview.drillAccuracyPct != null ? `${overview.drillAccuracyPct}%` : "—",
      label: "Overall Accuracy",
      caption: accuracyCaption(overview.drillAccuracyPct),
      iconSrc: "/dashboard/stat-accuracy.svg",
    },
  ]
}

function formatMissedAverage(value: number | null): string {
  if (value == null) return "—"
  const rounded = Math.round(value)
  return rounded > 0 ? `-${rounded}` : String(rounded)
}

function formatPercentileOrdinal(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—"
  const rounded = Math.round(value)
  const v = rounded % 100
  if (v >= 11 && v <= 13) return `${rounded}th`
  switch (rounded % 10) {
    case 1:
      return `${rounded}st`
    case 2:
      return `${rounded}nd`
    case 3:
      return `${rounded}rd`
    default:
      return `${rounded}th`
  }
}

export function mapOverviewToPerformance(overview: AnalyticsOverview): DashboardPerformanceOverview {
  return {
    practiceTestCount: overview.completedPrepTestCount,
    metrics: [
      {
        id: "best-score",
        label: "Best Score",
        value: overview.bestScaledScore != null ? String(Math.round(overview.bestScaledScore)) : "—",
      },
      {
        id: "avg-score",
        label: "Avg Score",
        value: overview.averageScaledScore != null ? String(Math.round(overview.averageScaledScore)) : "—",
      },
      {
        id: "percentile",
        label: "Percentile",
        value: formatPercentileOrdinal(overview.averagePercentile),
      },
      {
        id: "avg-lr",
        label: "Average LR",
        value: formatMissedAverage(overview.averageLrMissedPerPrepTest),
        valueClassName: "text-[var(--explanation-answered)]",
      },
      {
        id: "avg-rc",
        label: "Average RC",
        value: formatMissedAverage(overview.averageRcMissedPerPrepTest),
        valueClassName: "text-[var(--explanation-teal)]",
      },
    ],
  }
}

/** Signed local calendar days until `isoDate` (negative once that date has passed). */
function calendarDaysUntil(isoDate: string | null | undefined, now = new Date()): number | null {
  const day = toIsoDateOnly(isoDate)
  if (!day) return null
  const target = new Date(`${day}T12:00:00`)
  if (Number.isNaN(target.getTime())) return null
  const start = new Date(now)
  start.setHours(12, 0, 0, 0)
  return Math.ceil((target.getTime() - start.getTime()) / (1000 * 60 * 60 * 24))
}

export function daysUntilDate(isoDate: string | null | undefined, now = new Date()): number | null {
  const days = calendarDaysUntil(isoDate, now)
  if (days == null) return null
  return Math.max(0, days)
}

/** True only for an official LSAC window the student selected, once that window has started. */
export function isCurrentLsacTestAdministrationInProgress(
  isoDate: string | null | undefined,
  now = new Date(),
  plannedLsatWindow?: string | null,
): boolean {
  const window = findLsacTestWindow(isoDate, plannedLsatWindow)
  if (!window) return false
  const daysUntilStart = calendarDaysUntil(window.value, now)
  if (daysUntilStart == null) return false
  return daysUntilStart <= 0
}

export function formatTestDateInputValue(
  isoDate: string | null | undefined,
  plannedLsatWindow?: string | null,
): string {
  return formatLsacTestWindowLabel(isoDate, plannedLsatWindow)
}

export function formatLsacTestMeta(
  isoDate: string | null | undefined,
  plannedLsatWindow?: string | null,
): string {
  return formatLsacTestWindowMeta(isoDate, plannedLsatWindow)
}
