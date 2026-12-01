import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { Bookmark } from "lucide-react"

import { useStudentEntitlementOptional } from "@/features/app-shell/student-entitlement-context"
import { useGuestPricingModal } from "@/features/guest/pricing/guest-pricing-modal-provider"
import { shouldLimitFreeAnalyticsAccess } from "@/features/student/analytics/analytics-free-access"
import { AnalyticsInsightsFreePreview } from "@/features/student/components/analytics-insights-free-preview"
import { StudentPageLoader } from "@/features/student/components/student-page-loader"
import { StudentMain } from "@/features/student/components/student-main"
import {
  AnalyticsPrepTestHistory,
  OverviewHistoryShell,
  type OverviewHistoryTab,
} from "@/features/student/components/analytics-prep-test-history"
import {
  AnalyticsScoreProgressPanel,
  ScoreProgressChart,
  ScoreProgressTabs,
  SectionCard,
  StatTile,
  TargetGoalScoreControl,
  type ScoreProgressTab,
} from "@/features/student/analytics/components/analytics-overview-ui"
import { practiceSessionResultsPath } from "@/features/student/analytics/analytics-results-paths"
import {
  filterTrajectoryByTimeRange,
  mapDrillSessionToHistoryEntry,
  mapOverviewToHeadlineStats,
  mapOverviewToSecondaryStats,
  mapPrepTestSessionToHistoryEntry,
  mapPrioritiesToSections,
  mapSectionSessionToHistoryEntry,
  mapTrajectoryToScoreProgress,
  overviewScoresForTrajectoryWindow,
  withBestScoreFromTrajectory,
} from "@/features/student/analytics/map-analytics"
import {
  filterBookmarkedOnly,
  persistSessionBookmark,
  sessionBookmarkState,
  withSessionBookmark,
} from "@/features/student/analytics/session-bookmarks"
import {
  matchesAnalyticsSectionFilter,
  type AnalyticsSectionFilter,
} from "@/features/student/analytics/section-filter"
import { useAnalyticsApi, usePracticeApi, useUsersApi } from "@/features/student/analytics/hooks/use-analytics-api"
import { ensureStudyContext } from "@/features/student-session/ensure-student-session"
import {
  filterByTimeRange,
  getTimeRangeCutoff,
  TimeRangeSegmented,
  type TimeRangeValue,
} from "@/features/student/components/time-range-filter"
import type {
  AnalyticsOverview,
  PracticeSessionSummary,
  PriorityRow,
  TrajectoryPoint,
} from "@/lib/api/analytics"
import { peekCachedAnalyticsOverview } from "@/lib/api/analytics"
import type { PrepTestHistoryEntry } from "@/features/student/lib/mock-analytics-preptests"
import {
  AnalyticsChartSkeleton,
  AnalyticsHistorySkeleton,
  AnalyticsSkeletonBlock,
  AnalyticsStatsSkeleton,
} from "@/features/student/analytics/components/analytics-insights-skeletons"

const VALID_TABS = new Set(["overview", "priorities", "history"])
const OVERVIEW_HISTORY_PREVIEW_LIMIT = 4

function OverviewWeaknessesSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading weaknesses">
      {Array.from({ length: 2 }, (_, i) => (
        <div
          key={`weakness-skel-${i}`}
          className="rounded-[16px] border border-[var(--greyscale-100)] bg-[var(--greyscale-0)] p-4"
        >
          <AnalyticsSkeletonBlock className="h-4 w-40" />
          <AnalyticsSkeletonBlock className="mt-3 h-3 w-56" />
          <AnalyticsSkeletonBlock className="mt-4 h-16 w-full rounded-[12px]" />
        </div>
      ))}
    </div>
  )
}

function tabFromSearch(raw: string | null): string {
  if (raw && VALID_TABS.has(raw)) return raw
  return "overview"
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" })
  } catch {
    return iso
  }
}

function filterHistoryBySection(
  entries: PrepTestHistoryEntry[],
  sectionFilter: AnalyticsSectionFilter,
): PrepTestHistoryEntry[] {
  return entries.filter((entry) => matchesAnalyticsSectionFilter(entry.sectionType, sectionFilter))
}

function filterHistoryByTimeRange(
  entries: PrepTestHistoryEntry[],
  timeRange: TimeRangeValue,
): PrepTestHistoryEntry[] {
  return filterByTimeRange(entries, timeRange, (entry) => entry.takenAt)
}

function PrioritiesTab() {
  const analyticsApi = useAnalyticsApi()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<PriorityRow[]>([])

  useEffect(() => {
    if (!analyticsApi) {
      setLoading(false)
      setError("Supabase env is missing.")
      return
    }
    setLoading(true)
    void analyticsApi
      .getPriorities()
      .then(setRows)
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => setLoading(false))
  }, [analyticsApi])

  if (loading) {
    return <StudentPageLoader centered className="min-h-0 flex-1" label="Loading priorities…" />
  }
  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (rows.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-[var(--greyscale-100)] bg-[var(--greyscale-25)] px-4 py-6 text-sm text-[var(--greyscale-500)]">
        No typed question attempts yet. Priorities appear once answers are linked to question types.
      </p>
    )
  }

  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.questionTypeId} className="rounded-[12px] border border-[var(--greyscale-100)] bg-[var(--greyscale-0)] p-3 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase text-[var(--greyscale-500)]">{r.sectionType ?? "—"}</p>
              <p className="text-sm font-semibold text-[var(--field-focus)]">{r.name}</p>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                r.priorityTier === "highest"
                  ? "bg-red-100 text-red-800"
                  : r.priorityTier === "high" ||
                      (r.priorityTier == null && r.priorityLevel === "high")
                    ? "bg-orange-100 text-orange-800"
                    : r.priorityTier === "medium" || r.priorityLevel === "medium"
                      ? "bg-amber-100 text-amber-900"
                      : "bg-[#e8ecf2] text-[#4b5565]"
              }`}
            >
              {!r.unlocked
                ? "Keep practicing"
                : `${r.priorityTier ?? r.priorityLevel} priority`}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-[var(--greyscale-500)]">
            <span>
              Accuracy:{" "}
              <strong className="text-[var(--field-focus)]">
                {r.accuracyPct != null ? `${r.accuracyPct}%` : "Not enough data"}
              </strong>
            </span>
            {r.unlocked && r.goalAccuracy != null ? (
              <span>
                Goal: <strong className="text-[var(--field-focus)]">{r.goalAccuracy}%</strong>
              </span>
            ) : null}
            {r.unlocked && r.extraCorrectNeededPerTest != null && r.extraCorrectNeededPerTest > 0 ? (
              <span>
                Need <strong className="text-[var(--field-focus)]">+{r.extraCorrectNeededPerTest}</strong> correct /
                test
              </span>
            ) : null}
            <span>
              Attempts: <strong className="text-[var(--field-focus)]">{r.attemptCount}</strong>
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}

function HistoryTab() {
  const analyticsApi = useAnalyticsApi()
  const practiceApi = usePracticeApi()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [sessions, setSessions] = useState<PracticeSessionSummary[]>([])
  const [pendingId, setPendingId] = useState<string | null>(null)

  useEffect(() => {
    if (!analyticsApi) return
    setLoading(true)
    void analyticsApi
      .getSessions({ limit: 50, offset: 0 })
      .then(({ sessions: s }) => setSessions(s))
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => setLoading(false))
  }, [analyticsApi])

  async function toggleBookmark(s: PracticeSessionSummary) {
    if (!practiceApi) return
    const next = !s.bookmarked
    setPendingId(s.id)
    setSessions((prev) => prev.map((x) => (x.id === s.id ? { ...x, bookmarked: next } : x)))
    try {
      await practiceApi.updateSession({ sessionId: s.id, bookmarked: next })
    } catch {
      setSessions((prev) => prev.map((x) => (x.id === s.id ? { ...x, bookmarked: s.bookmarked } : x)))
    } finally {
      setPendingId(null)
    }
  }

  if (!analyticsApi) return <p className="text-sm text-red-600">Supabase env is missing.</p>
  if (loading) {
    return <StudentPageLoader centered className="min-h-0 flex-1" label="Loading practice history…" />
  }
  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (sessions.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-[var(--greyscale-100)] bg-[var(--greyscale-25)] px-4 py-6 text-sm text-[var(--greyscale-500)]">
        No sessions yet. Completed drills, sections, and PrepTests will show up here.
      </p>
    )
  }

  return (
    <ul className="divide-y divide-[var(--greyscale-100)] rounded-[12px] border border-[var(--greyscale-100)] bg-[var(--greyscale-0)] shadow-sm">
      {sessions.map((s) => (
        <li
          key={s.id}
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${s.excluded ? "opacity-50" : ""}`}
        >
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase text-[var(--greyscale-500)]">{s.kind}</p>
            <p className="truncate text-sm font-medium text-[var(--field-focus)]">
              {s.prepTestTitle ?? s.sectionTitle ?? "Practice session"}
            </p>
            <p className="text-[11px] text-[var(--greyscale-500)]">
              {formatShortDate(s.startedAt)}
              {s.completedAt ? ` · Completed ${formatShortDate(s.completedAt)}` : " · In progress"}
              {s.scaledScore != null ? ` · Scaled ${s.scaledScore}` : s.rawScore != null ? ` · Raw ${s.rawScore}` : ""}
            </p>
          </div>
          <button
            type="button"
            className="flex shrink-0 items-center gap-1 rounded-[8px] border border-[var(--greyscale-100)] px-2.5 py-1 text-xs text-[var(--field-focus)] hover:bg-[var(--greyscale-25)] disabled:opacity-50"
            disabled={pendingId === s.id || !practiceApi}
            onClick={() => void toggleBookmark(s)}
            aria-pressed={s.bookmarked}
          >
            <Bookmark className={`size-4 ${s.bookmarked ? "fill-[var(--primary)] text-[var(--primary)]" : ""}`} aria-hidden />
            {s.bookmarked ? "Saved" : "Bookmark"}
          </button>
        </li>
      ))}
    </ul>
  )
}

function OverviewTab() {
  const analyticsApi = useAnalyticsApi()
  const practiceApi = usePracticeApi()
  const usersApi = useUsersApi()
  const navigate = useNavigate()
  const [seededOverview] = useState(() => peekCachedAnalyticsOverview())
  const [bundleReady, setBundleReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [overviewByRange, setOverviewByRange] = useState<
    Partial<Record<TimeRangeValue, AnalyticsOverview>>
  >(() => (seededOverview ? { all: seededOverview } : {}))
  const [scoreTab, setScoreTab] = useState<ScoreProgressTab>("both")
  const [timeRange, setTimeRange] = useState<TimeRangeValue>("all")
  const [trajectoryPoints, setTrajectoryPoints] = useState<TrajectoryPoint[]>([])
  const [sections, setSections] = useState<ReturnType<typeof mapPrioritiesToSections>>([])
  const [goalScore, setGoalScore] = useState<number | null>(null)
  const [savingGoalScore, setSavingGoalScore] = useState(false)
  const [goalScoreError, setGoalScoreError] = useState<string | null>(null)
  const [drillHistory, setDrillHistory] = useState<PrepTestHistoryEntry[]>([])
  const [sectionHistory, setSectionHistory] = useState<PrepTestHistoryEntry[]>([])
  const [prepTestHistory, setPrepTestHistory] = useState<PrepTestHistoryEntry[]>([])
  const [drillBookmarkedOnly, setDrillBookmarkedOnly] = useState(false)
  const [sectionBookmarkedOnly, setSectionBookmarkedOnly] = useState(false)
  const [prepTestBookmarkedOnly, setPrepTestBookmarkedOnly] = useState(false)
  const [drillSectionFilter, setDrillSectionFilter] = useState<AnalyticsSectionFilter>("all")
  const [sectionSectionFilter, setSectionSectionFilter] = useState<AnalyticsSectionFilter>("all")
  const [historyTab, setHistoryTab] = useState<OverviewHistoryTab>("all")

  useEffect(() => {
    if (!analyticsApi) {
      setError("Supabase env is missing.")
      return
    }
    let cancelled = false
    // Goal score is non-blocking — reuse shared student-session cache instead of a
    // duplicate users-get-study-context call that delayed overview paint.
    void ensureStudyContext()
      .then((studyContext) => {
        if (cancelled) return
        setGoalScore(studyContext?.preferences?.goalScore ?? null)
        setGoalScoreError(null)
      })
      .catch(() => {
        if (!cancelled) setGoalScoreError(null)
      })
    void analyticsApi
      .getPageBundle("overview")
      .then((bundle) => {
        if (cancelled) return
        const allOverview = bundle.overview
        if (!allOverview) throw new Error("No overview returned from analytics")
        setTrajectoryPoints(bundle.trajectory ?? [])
        setSections(mapPrioritiesToSections(bundle.priorities ?? []))
        setDrillHistory(
          (bundle.drillSessions?.sessions ?? [])
            .map(mapDrillSessionToHistoryEntry)
            .filter((e): e is PrepTestHistoryEntry => e != null),
        )
        setSectionHistory(
          (bundle.sectionSessions?.sessions ?? [])
            .map(mapSectionSessionToHistoryEntry)
            .filter((e): e is PrepTestHistoryEntry => e != null),
        )
        setPrepTestHistory(
          (bundle.prepTestSessions?.sessions ?? [])
            .map(mapPrepTestSessionToHistoryEntry)
            .filter((e): e is PrepTestHistoryEntry => e != null),
        )
        setOverviewByRange({ all: allOverview })
        setBundleReady(true)
      })
      .catch((e) => {
        if (cancelled) return
        setError(e instanceof Error ? e.message : "Failed to load")
      })
    return () => {
      cancelled = true
    }
  }, [analyticsApi])

  // Fetch overview for the selected range on demand.
  useEffect(() => {
    if (!analyticsApi || timeRange === "all") return
    if (overviewByRange[timeRange]) return
    let cancelled = false
    const completedSince = getTimeRangeCutoff(timeRange)?.toISOString()
    void analyticsApi
      .getOverview(completedSince ? { completedSince } : undefined)
      .then((overview) => {
        if (cancelled) return
        setOverviewByRange((prev) =>
          prev[timeRange] ? prev : { ...prev, [timeRange]: overview },
        )
      })
      .catch(() => {
        // Keep trajectory-derived fallback metrics; initial load error handling covers hard failures.
      })
    return () => {
      cancelled = true
    }
  }, [analyticsApi, overviewByRange, timeRange])

  const rangedTrajectoryPoints = useMemo(
    () => filterTrajectoryByTimeRange(trajectoryPoints, timeRange),
    [timeRange, trajectoryPoints],
  )

  const overview = useMemo(() => {
    const cached = overviewByRange[timeRange]
    if (cached) {
      if (timeRange === "all") return withBestScoreFromTrajectory(cached, trajectoryPoints)
      return cached
    }
    // Fallback while a range is still loading: recompute scores from trajectory instantly.
    const allTime = overviewByRange.all
    if (!allTime) return null
    if (timeRange === "all") return withBestScoreFromTrajectory(allTime, trajectoryPoints)
    return overviewScoresForTrajectoryWindow(allTime, rangedTrajectoryPoints)
  }, [overviewByRange, rangedTrajectoryPoints, timeRange, trajectoryPoints])

  const refreshPrioritySections = useCallback(async () => {
    if (!analyticsApi) return
    const priorities = await analyticsApi.getPriorities()
    setSections(mapPrioritiesToSections(priorities))
  }, [analyticsApi])

  const handleGoalScoreChange = useCallback(
    async (nextScore: number) => {
      if (!usersApi) {
        setGoalScoreError("Unable to save goal score right now.")
        return
      }
      const previous = goalScore
      setGoalScore(nextScore)
      setSavingGoalScore(true)
      setGoalScoreError(null)
      try {
        const prefs = await usersApi.updateStudyPreferences({ goalScore: nextScore })
        setGoalScore(prefs.goalScore)
        await refreshPrioritySections()
      } catch (e) {
        setGoalScore(previous)
        setGoalScoreError(e instanceof Error ? e.message : "Failed to update goal score")
      } finally {
        setSavingGoalScore(false)
      }
    },
    [goalScore, refreshPrioritySections, usersApi],
  )

  const trajectory = useMemo(
    () => mapTrajectoryToScoreProgress(rangedTrajectoryPoints),
    [rangedTrajectoryPoints],
  )

  const headlineStats = useMemo(
    () =>
      overview
        ? mapOverviewToHeadlineStats(overview, {
            bestCaptionDetail: timeRange === "all" ? "all-time high" : "in selected range",
          })
        : [],
    [overview, timeRange],
  )
  const secondaryStats = useMemo(
    () => (overview ? mapOverviewToSecondaryStats(overview) : []),
    [overview],
  )

  const visibleDrillHistory = useMemo(
    () =>
      filterBookmarkedOnly(
        filterHistoryBySection(filterHistoryByTimeRange(drillHistory, timeRange), drillSectionFilter),
        drillBookmarkedOnly,
      ),
    [drillBookmarkedOnly, drillHistory, drillSectionFilter, timeRange],
  )
  const visibleSectionHistory = useMemo(
    () =>
      filterBookmarkedOnly(
        filterHistoryBySection(
          filterHistoryByTimeRange(sectionHistory, timeRange),
          sectionSectionFilter,
        ),
        sectionBookmarkedOnly,
      ),
    [sectionBookmarkedOnly, sectionHistory, sectionSectionFilter, timeRange],
  )
  const visiblePrepTestHistory = useMemo(
    () =>
      filterBookmarkedOnly(filterHistoryByTimeRange(prepTestHistory, timeRange), prepTestBookmarkedOnly),
    [prepTestBookmarkedOnly, prepTestHistory, timeRange],
  )

  const toggleHistoryBookmark = useCallback(
    (
      id: string,
      setEntries: Dispatch<SetStateAction<PrepTestHistoryEntry[]>>,
      entries: PrepTestHistoryEntry[],
    ) => {
      const previous = sessionBookmarkState(entries, id)
      const next = !previous
      setEntries((prev) => withSessionBookmark(prev, id, next))
      void persistSessionBookmark({
        sessionId: id,
        bookmarked: next,
        practiceApi,
        onFailure: () => setEntries((prev) => withSessionBookmark(prev, id, previous)),
      })
    },
    [practiceApi],
  )

  if (error && !overview) {
    return <p className="text-sm text-red-600">{error}</p>
  }

  const showStats = overview != null
  const showDetails = bundleReady

  return (
    <div className="flex flex-col gap-6 pb-8">
      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      <section className="flex w-full flex-col gap-4">
        <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-lg font-bold leading-[1.3] text-[var(--color-student-heading)]">Overview</h2>
          <TimeRangeSegmented value={timeRange} onChange={setTimeRange} className="shrink-0" />
        </div>

        {showStats ? (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              {headlineStats.map((stat) => (
                <StatTile key={stat.id} stat={stat} />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
              {secondaryStats.map((stat) => (
                <StatTile key={stat.id} stat={stat} />
              ))}
            </div>
          </>
        ) : (
          <AnalyticsStatsSkeleton label="Loading overview stats" />
        )}
      </section>

      {showDetails ? (
        <AnalyticsScoreProgressPanel
          title="Test Performance History"
          legend={<ScoreProgressTabs value={scoreTab} onChange={setScoreTab} />}
          chart={<ScoreProgressChart points={trajectory} tab={scoreTab} />}
          footer={
            <>
              <span className="flex items-center gap-2 px-4 text-sm leading-[1.5] tracking-[0.02em] text-[var(--greyscale-500)]">
                <span className="size-4 shrink-0 rounded-full bg-[var(--primary)]" aria-hidden />
                Regular Score
              </span>
              <span className="flex items-center gap-2 px-4 text-sm leading-[1.5] tracking-[0.02em] text-[var(--greyscale-500)]">
                <span className="size-4 shrink-0 rounded-full bg-[#ff6f00]" aria-hidden />
                Untimed Review
              </span>
            </>
          }
        />
      ) : (
        <AnalyticsChartSkeleton />
      )}

      <section className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="m-0 text-base font-bold leading-[1.3] text-[var(--color-student-heading)]">
              Top Weaknesses by Section
            </h2>
            <p className="mt-1 text-xs text-[var(--primary-100)]">
              Target % follows your target LSAT score. Open Review or Drill to practice.
            </p>
          </div>
          <TargetGoalScoreControl
            value={goalScore}
            disabled={savingGoalScore || !usersApi || !showDetails}
            onChange={(score) => void handleGoalScoreChange(score)}
          />
        </div>
        {goalScoreError ? <p className="text-sm text-red-600">{goalScoreError}</p> : null}
        {!showDetails ? (
          <OverviewWeaknessesSkeleton />
        ) : sections.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--greyscale-100)] bg-[var(--greyscale-25)] px-4 py-6 text-sm text-[var(--greyscale-500)]">
            Question-type reports appear once you answer questions linked to LR/RC types.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {sections.map((section) => (
              <SectionCard key={section.id} section={section} />
            ))}
          </div>
        )}
      </section>

      {!showDetails ? (
        <AnalyticsHistorySkeleton />
      ) : (
        <OverviewHistoryShell activeTab={historyTab} onTabChange={setHistoryTab}>
          {historyTab === "all" || historyTab === "drill" ? (
            <AnalyticsPrepTestHistory
              alwaysShowViewMore
              title="Drill History"
              emptyNoun="drills"
              visibleEntries={visibleDrillHistory}
              bookmarkedOnly={drillBookmarkedOnly}
              onBookmarkedOnlyChange={setDrillBookmarkedOnly}
              sectionFilter={drillSectionFilter}
              onSectionFilterChange={setDrillSectionFilter}
              onToggleBookmark={(id) => toggleHistoryBookmark(id, setDrillHistory, drillHistory)}
              onSelectEntry={(id) => navigate(practiceSessionResultsPath(id, { source: "drill" }))}
              previewLimit={OVERVIEW_HISTORY_PREVIEW_LIMIT}
              viewMoreHref="/app/analytics/drills"
            />
          ) : null}

          {historyTab === "all" || historyTab === "section" ? (
            <AnalyticsPrepTestHistory
              alwaysShowViewMore
              title="Section History"
              emptyNoun="sections"
              brBarColor="var(--destructive)"
              visibleEntries={visibleSectionHistory}
              bookmarkedOnly={sectionBookmarkedOnly}
              onBookmarkedOnlyChange={setSectionBookmarkedOnly}
              sectionFilter={sectionSectionFilter}
              onSectionFilterChange={setSectionSectionFilter}
              onToggleBookmark={(id) => toggleHistoryBookmark(id, setSectionHistory, sectionHistory)}
              onSelectEntry={(id) => navigate(practiceSessionResultsPath(id, { source: "section" }))}
              previewLimit={OVERVIEW_HISTORY_PREVIEW_LIMIT}
              viewMoreHref="/app/analytics/sections"
            />
          ) : null}

          {historyTab === "all" || historyTab === "preptest" ? (
            <AnalyticsPrepTestHistory
              alwaysShowViewMore
              title="PrepTest History"
              emptyNoun="PrepTests"
              visibleEntries={visiblePrepTestHistory}
              bookmarkedOnly={prepTestBookmarkedOnly}
              onBookmarkedOnlyChange={setPrepTestBookmarkedOnly}
              onToggleBookmark={(id) => toggleHistoryBookmark(id, setPrepTestHistory, prepTestHistory)}
              onSelectEntry={(id) => navigate(`/app/analytics/preptests/results/${encodeURIComponent(id)}`)}
              onOpenPractice={(id) => navigate(`/app/analytics/preptests/results/${encodeURIComponent(id)}`)}
              previewLimit={OVERVIEW_HISTORY_PREVIEW_LIMIT}
              viewMoreHref="/app/analytics/preptests"
            />
          ) : null}
        </OverviewHistoryShell>
      )}
    </div>
  )
}

function AnalyticsPage() {
  const [params] = useSearchParams()
  const tab = tabFromSearch(params.get("tab"))
  const entitlement = useStudentEntitlementOptional()
  const { openLockedContentModal } = useGuestPricingModal()
  const limitFreeAccess = shouldLimitFreeAnalyticsAccess({
    accessState: entitlement?.entitlement?.accessState,
    hasActiveCore: entitlement?.entitlement?.hasActiveCore,
    isLsacSetupRequired: entitlement?.isLsacSetupRequired,
  })

  const previewMode = entitlement?.isLsacSetupRequired ? "lsac-setup" : "free"

  return (
    <StudentMain
      contentClassName="flex min-h-0 flex-1 flex-col pb-8"
      showLsacLicenseBanner={limitFreeAccess}
    >
      {limitFreeAccess ? (
        <AnalyticsInsightsFreePreview
          variant="overview"
          mode={previewMode}
          onLockedAction={() => openLockedContentModal("analytics")}
        />
      ) : (
        <>
          {tab === "overview" ? <OverviewTab /> : null}
          {tab === "priorities" ? <PrioritiesTab /> : null}
          {tab === "history" ? <HistoryTab /> : null}
        </>
      )}
    </StudentMain>
  )
}

export { AnalyticsPage }
