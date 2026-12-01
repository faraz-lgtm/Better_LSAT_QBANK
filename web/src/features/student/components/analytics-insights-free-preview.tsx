import { Link } from "react-router-dom"

import { Button } from "@/components/ui/button"
import {
  STUDENT_DIAGNOSTIC_HREF,
  STUDENT_FREE_STRATEGY_CALL_HREF,
} from "@/features/app-shell/student-nav-config"
import { LSAC_LINK_HREF } from "@/features/dashboard/components/dashboard-lsac-link-required-dialog"
import { useFreePlanTutoringSessions } from "@/features/dashboard/hooks/use-free-plan-tutoring-sessions"
import { SectionInitialBadge } from "@/features/student/drills/section-initial-badge"
import {
  OVERVIEW_TIME_RANGE_OPTIONS,
  TimeRangeSegmented,
} from "@/features/student/components/time-range-filter"
import { cn } from "@/lib/utils"

export type AnalyticsInsightsFreePreviewVariant = "overview" | "drills" | "sections" | "preptests"
export type AnalyticsInsightsFreePreviewMode = "free" | "lsac-setup"

type AnalyticsInsightsFreePreviewProps = {
  variant: AnalyticsInsightsFreePreviewVariant
  mode?: AnalyticsInsightsFreePreviewMode
  onLockedAction: () => void
}

const INSIGHTS_OVERVIEW_FIGMA = "/figma/insights-overview" as const


const OVERVIEW_EXAMPLE_HEADLINE = [
  {
    id: "best-score",
    label: "Best Score",
    value: "164",
    caption: "88th percentile",
    progressPct: null as number | null,
  },
  {
    id: "average-score",
    label: "Average Score",
    value: "158",
    caption: null as string | null,
    progressPct: 66,
  },
] as const

const OVERVIEW_EXAMPLE_SECONDARY = [
  { id: "avg-lr", label: "Logical Reasoning Avg", value: "-6" },
  { id: "avg-rc", label: "Reading Comp Avg", value: "-5" },
  { id: "avg-time", label: "Avg Time / Question", value: "1:24" },
  { id: "accuracy", label: "Question Accuracy", value: "78%" },
] as const

const DRILLS_EXAMPLE_STATS = [
  { id: "drills-mean", label: "Drills Mean", value: "-8" },
  { id: "accuracy", label: "Accuracy", value: "78%" },
  { id: "question-drilled", label: "Question Drilled", value: "142" },
  { id: "question-accuracy", label: "Question Accuracy", value: "78%" },
] as const

const SECTIONS_EXAMPLE_STATS = [
  { id: "peak-performance", label: "Peak Performance", value: "-3" },
  { id: "trailing-average", label: "Trailing Average", value: "-5.2" },
  { id: "accuracy", label: "Accuracy", value: "81%" },
  { id: "momentum", label: "Momentum", value: "+1.4" },
] as const

const PREPTEST_EXAMPLE_STATS = [
  { id: "peak-score", label: "Peak Score", value: "164" },
  { id: "target-gap", label: "Target Gap", value: "-6" },
  { id: "score-variance", label: "Score Variance", value: "8 pts" },
  { id: "section-drop-off", label: "Section Drop-off", value: "-2.5%" },
] as const

const SECTION_KIND_CARDS = [
  { id: "LR" as const, title: "Logical Reasoning", selected: true, value: "-4" },
  { id: "RC" as const, title: "Reading Comprehension", selected: false, value: "-6" },
] as const

function OverviewExampleStatCard({
  label,
  value,
  caption,
  progressPct,
  showLock,
  compact = false,
}: {
  label: string
  value: string
  caption?: string | null
  progressPct?: number | null
  showLock: boolean
  compact?: boolean
}) {
  return (
    <article
      className={cn(
        "flex min-w-0 flex-col rounded-[12px] border border-[var(--greyscale-100)] bg-[var(--greyscale-50)]",
        compact ? "gap-1.5 p-4" : "gap-2 p-[18px]",
      )}
      aria-hidden
    >
      <div className="flex items-start justify-between gap-2">
        <p
          className={cn(
            "m-0 font-semibold leading-normal text-[var(--greyscale-500)]",
            compact ? "text-[11px]" : "text-[13px]",
          )}
        >
          {label}
        </p>
        {showLock ? (
          <img
            src={`${INSIGHTS_OVERVIEW_FIGMA}/stat-lock-icon.svg`}
            alt=""
            width={16}
            height={16}
            className="mt-0.5 max-w-none shrink-0 opacity-70"
            draggable={false}
          />
        ) : null}
      </div>
      <p
        className={cn(
          "m-0 font-bold leading-normal text-[var(--greyscale-300)]",
          compact ? "text-[22px]" : "text-[30px]",
        )}
      >
        {value}
      </p>
      {caption ? (
        <span className="inline-flex w-fit items-center rounded-[6px] bg-[var(--greyscale-100)] px-2 py-[3px] text-[11px] font-normal leading-normal text-[var(--greyscale-300)]">
          {caption}
        </span>
      ) : null}
      {typeof progressPct === "number" ? (
        <div className="h-1 w-full rounded-[2px] bg-[var(--greyscale-100)]">
          <div
            className="h-1 rounded-[2px] bg-[var(--greyscale-300)]"
            style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
          />
        </div>
      ) : null}
    </article>
  )
}

function InsightsExampleBanner({ productLabel }: { productLabel: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-[6px] bg-[#fff4e0] px-2 py-[3px] text-[11px] font-bold leading-normal text-[#9a5b00]">
        EXAMPLE
      </span>
      <p className="m-0 text-xs font-normal leading-normal text-[var(--greyscale-500)]">
        This is what your <span className="font-bold">{productLabel}</span> will look like once you
        start practicing.
      </p>
    </div>
  )
}


function OverviewExampleStatsCard({ showLocks }: { showLocks: boolean }) {
  return (
    <section
      className="flex w-full flex-col gap-3.5 rounded-[12px] border border-[var(--greyscale-100)] bg-[var(--greyscale-0)] p-5"
      data-testid="analytics-overview-example-stats"
      aria-hidden
    >
      <InsightsExampleBanner productLabel="Overview" />

      <div className="grid gap-3.5 md:grid-cols-2">
        {OVERVIEW_EXAMPLE_HEADLINE.map((stat) => (
          <OverviewExampleStatCard
            key={stat.id}
            label={stat.label}
            value={stat.value}
            caption={stat.caption}
            progressPct={stat.progressPct}
            showLock={showLocks}
          />
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        {OVERVIEW_EXAMPLE_SECONDARY.map((stat) => (
          <OverviewExampleStatCard
            key={stat.id}
            label={stat.label}
            value={stat.value}
            showLock={showLocks}
            compact
          />
        ))}
      </div>
    </section>
  )
}

function InsightsExampleStatsRow({
  productLabel,
  stats,
  showLocks,
  testId,
}: {
  productLabel: string
  stats: ReadonlyArray<{ id: string; label: string; value: string }>
  showLocks: boolean
  testId: string
}) {
  return (
    <section
      className="flex w-full flex-col gap-3.5 rounded-[12px] border border-[var(--greyscale-100)] bg-[var(--greyscale-0)] p-5"
      data-testid={testId}
      aria-hidden
    >
      <InsightsExampleBanner productLabel={productLabel} />
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        {stats.map((stat) => (
          <OverviewExampleStatCard
            key={stat.id}
            label={stat.label}
            value={stat.value}
            showLock={showLocks}
            compact
          />
        ))}
      </div>
    </section>
  )
}


function OverviewEmptyPracticePanel({ showBookCall }: { showBookCall: boolean }) {
  return (
    <section className="flex w-full flex-col items-center gap-3 rounded-[16px] border border-[var(--greyscale-100)] bg-[var(--greyscale-0)] px-8 py-14">
      <div className="flex size-14 items-center justify-center rounded-[14px] bg-[var(--primary-25)]">
        <img
          src={`${INSIGHTS_OVERVIEW_FIGMA}/empty-chart-icon.svg`}
          alt=""
          width={28}
          height={28}
          className="size-7 max-w-none shrink-0"
          draggable={false}
        />
      </div>
      <h3 className="m-0 text-center text-xl font-bold leading-normal text-[var(--color-student-heading)]">
        Start practicing to see your data
      </h3>
      <p className="m-0 max-w-[460px] text-center text-sm leading-[21px] text-[var(--greyscale-500)]">
        Your scores, section averages and performance history will appear here once you complete a
        diagnostic, drill, section or PrepTest.
      </p>
      <div className="flex flex-col items-stretch gap-3 pt-4 sm:flex-row sm:items-center sm:justify-center">
        <Button asChild className="h-12 rounded-[14px] px-4 text-base font-semibold tracking-[0.32px]">
          <Link to={STUDENT_DIAGNOSTIC_HREF}>Take the Diagnostic Test</Link>
        </Button>
        {showBookCall ? (
          <Button
            asChild
            variant="outlineStatic"
            className="h-12 rounded-[14px] px-4 text-base font-semibold tracking-[0.32px]"
          >
            <Link to={STUDENT_FREE_STRATEGY_CALL_HREF}>Book Your Free 15-Minute Call</Link>
          </Button>
        ) : null}
      </div>
    </section>
  )
}


function OverviewLsacLinkPanel({ showBookCall }: { showBookCall: boolean }) {
  return (
    <section
      className="flex w-full flex-col items-center gap-3 rounded-[16px] border border-[var(--greyscale-100)] bg-[var(--greyscale-0)] px-8 py-14"
      data-testid="analytics-overview-lsac-link-panel"
    >
      <div className="flex size-14 items-center justify-center rounded-[14px] bg-[var(--primary-25)]">
        <img
          src={`${INSIGHTS_OVERVIEW_FIGMA}/lsac-link-icon.svg`}
          alt=""
          width={28}
          height={28}
          className="max-w-none shrink-0"
          draggable={false}
        />
      </div>
      <p className="m-0 text-center text-[11px] font-semibold leading-normal tracking-[0.88px] text-[var(--greyscale-500)]">
        PREMIUM
      </p>
      <h3 className="m-0 text-center text-xl font-bold leading-normal text-[var(--color-student-heading)]">
        Link your LSAC account to see your data
      </h3>
      <p className="m-0 max-w-[480px] text-center text-sm leading-[21px] text-[var(--greyscale-500)]">
        Your Premium plan includes Official LSAT PrepPlus content through LawHub. Link your LSAC
        account to unlock PrepTests, drills and sections — your scores and performance history will
        appear here as you practice.
      </p>
      <div className="flex flex-col items-stretch gap-3 pt-4 sm:flex-row sm:items-center sm:justify-center">
        <Button
          asChild
          className="h-12 rounded-2xl px-4 text-base font-semibold tracking-[0.32px] shadow-[0px_1px_1px_rgba(13,13,18,0.06)]"
        >
          <Link to={LSAC_LINK_HREF}>Link LSAC account</Link>
        </Button>
        {showBookCall ? (
          <Button
            asChild
            variant="outlineStatic"
            className="h-12 rounded-2xl px-4 text-base font-semibold tracking-[0.32px]"
          >
            <Link to={STUDENT_FREE_STRATEGY_CALL_HREF}>Book Your Free 15-Minute Call</Link>
          </Button>
        ) : null}
      </div>
      <p className="m-0 max-w-[520px] pt-2 text-center text-xs leading-normal text-[var(--greyscale-400)]">
        Takes about 2 minutes. The LawHub fee goes to LSAC; one PrepPlus subscription works across
        prep platforms.
      </p>
    </section>
  )
}

function InsightsCtaPanel({
  mode,
  showBookCall,
}: {
  mode: AnalyticsInsightsFreePreviewMode
  showBookCall: boolean
}) {
  if (mode === "lsac-setup") {
    return <OverviewLsacLinkPanel showBookCall={showBookCall} />
  }
  return <OverviewEmptyPracticePanel showBookCall={showBookCall} />
}

function InsightsFreePreviewHeader({ title }: { title: string }) {
  return (
    <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-3">
      <h2 className="m-0 text-lg font-semibold leading-[1.4] tracking-[0.36px] text-[var(--color-student-heading)]">
        {title}
      </h2>
      <div className="pointer-events-none opacity-40" aria-hidden>
        <TimeRangeSegmented
          value="all"
          onChange={() => undefined}
          options={OVERVIEW_TIME_RANGE_OPTIONS}
        />
      </div>
    </div>
  )
}


function SectionsExampleKindSwitcher({ showLocks }: { showLocks: boolean }) {
  return (
    <div className="grid gap-6 md:grid-cols-2" aria-hidden>
      {SECTION_KIND_CARDS.map((card) => (
        <div
          key={card.id}
          className={cn(
            "flex flex-col items-start rounded-[18px] border border-solid p-6 shadow-[0px_5px_5px_rgba(13,13,18,0.04),0px_4px_4px_rgba(13,13,18,0.02)]",
            card.selected
              ? "border-[var(--primary)] bg-[var(--primary-25)]"
              : "border-[var(--greyscale-100)] bg-[var(--greyscale-0)]",
          )}
        >
          <div className="flex w-full items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <SectionInitialBadge section={card.id} variant="compact" />
              <span className="text-base font-semibold leading-[1.35] text-[var(--greyscale-500)]">
                {card.title}
              </span>
            </div>
            {showLocks ? (
              <img
                src={`${INSIGHTS_OVERVIEW_FIGMA}/stat-lock-icon.svg`}
                alt=""
                width={16}
                height={16}
                className="mt-1 max-w-none shrink-0"
                draggable={false}
              />
            ) : null}
          </div>
          <p className="m-0 mt-1.5 pl-11 text-sm font-semibold leading-[1.5] tracking-[0.28px] text-[var(--greyscale-300)]">
            {card.value}
          </p>
        </div>
      ))}
    </div>
  )
}

type InsightsPreviewBodyProps = {
  mode: AnalyticsInsightsFreePreviewMode
  showBookCall: boolean
}


function OverviewInsightsFreePreview({ mode, showBookCall }: InsightsPreviewBodyProps) {
  return (
    <div
      className="flex flex-col gap-6 pb-8"
      data-testid="analytics-insights-free-preview"
      data-variant="overview"
      data-mode={mode}
    >
      <InsightsFreePreviewHeader title="Overview" />

      <div className="flex flex-col gap-6">
        <OverviewExampleStatsCard showLocks={mode === "free"} />
        <InsightsCtaPanel mode={mode} showBookCall={showBookCall} />
      </div>
    </div>
  )
}


function DrillsInsightsFreePreview({ mode, showBookCall }: InsightsPreviewBodyProps) {
  const showLocks = mode === "free"
  return (
    <div
      className="flex flex-col gap-6 pb-8"
      data-testid="analytics-insights-free-preview"
      data-variant="drills"
      data-mode={mode}
    >
      <InsightsFreePreviewHeader title="Drills" />

      <div className="flex flex-col gap-6">
        <InsightsExampleStatsRow
          productLabel="Drills"
          stats={DRILLS_EXAMPLE_STATS}
          showLocks={showLocks}
          testId="analytics-drills-example-stats"
        />
        <InsightsCtaPanel mode={mode} showBookCall={showBookCall} />
      </div>
    </div>
  )
}


function SectionsInsightsFreePreview({ mode, showBookCall }: InsightsPreviewBodyProps) {
  const showLocks = mode === "free"
  return (
    <div
      className="flex flex-col gap-6 pb-8"
      data-testid="analytics-insights-free-preview"
      data-variant="sections"
      data-mode={mode}
    >
      <InsightsFreePreviewHeader title="Section Insights" />

      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-6">
          <SectionsExampleKindSwitcher showLocks={showLocks} />
          <InsightsExampleStatsRow
            productLabel="Section Insights"
            stats={SECTIONS_EXAMPLE_STATS}
            showLocks={showLocks}
            testId="analytics-sections-example-stats"
          />
        </div>

        <InsightsCtaPanel mode={mode} showBookCall={showBookCall} />
      </div>
    </div>
  )
}


function PrepTestsInsightsFreePreview({ mode, showBookCall }: InsightsPreviewBodyProps) {
  const showLocks = mode === "free"
  return (
    <div
      className="flex flex-col gap-6 pb-8"
      data-testid="analytics-insights-free-preview"
      data-variant="preptests"
      data-mode={mode}
    >
      <InsightsFreePreviewHeader title="PrepTest Insights" />

      <div className="flex flex-col gap-6">
        <InsightsExampleStatsRow
          productLabel="PrepTest Insights"
          stats={PREPTEST_EXAMPLE_STATS}
          showLocks={showLocks}
          testId="analytics-preptests-example-stats"
        />
        <InsightsCtaPanel mode={mode} showBookCall={showBookCall} />
      </div>
    </div>
  )
}


function AnalyticsInsightsFreePreview({
  variant,
  mode = "free",
}: AnalyticsInsightsFreePreviewProps) {
  const { hasBookedCall } = useFreePlanTutoringSessions()
  const showBookCall = !hasBookedCall

  if (variant === "overview") {
    return <OverviewInsightsFreePreview mode={mode} showBookCall={showBookCall} />
  }

  if (variant === "drills") {
    return <DrillsInsightsFreePreview mode={mode} showBookCall={showBookCall} />
  }

  if (variant === "sections") {
    return <SectionsInsightsFreePreview mode={mode} showBookCall={showBookCall} />
  }

  return <PrepTestsInsightsFreePreview mode={mode} showBookCall={showBookCall} />
}

export { AnalyticsInsightsFreePreview }
