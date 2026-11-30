import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"

import { DrillConfigField, DrillConfigSelectField } from "@/features/student/drills/drill-config-field"
import { type DrillDifficulty } from "@/features/student/drills/drill-types"
import { DrillTimingMenu } from "@/features/student/drills/drill-timing-menu"
import { isValidDrillTiming } from "@/features/student/drills/drill-timing"
import { SectionInitialBadge } from "@/features/student/drills/section-initial-badge"
import { useAccommodations } from "@/features/student/accommodations/accommodations-context"
import { SectionBuildMyOwnFields, SectionBuildMyOwnHeader } from "@/features/student/sections/section-build-my-own"
import {
  formatSectionPoolLabel,
  type SectionShowAnswers,
  type SectionType,
} from "@/features/student/sections/section-types"
import { createPracticeApi } from "@/lib/api/practice"
import { getSupabaseBrowserClient } from "@/lib/supabase/client"

const sectionCopy: Record<
  SectionType,
  { title: string; countLabel: string; sectionDescription: string; startLabel: string }
> = {
  LR: {
    title: "Logical Reasoning",
    countLabel: "16-20 Questions",
    sectionDescription: "Select your focus",
    startLabel: "Start LR Section",
  },
  RC: {
    title: "Reading Comprehension",
    countLabel: "4 Passages",
    sectionDescription: "Select passage section",
    startLabel: "Start RC Section",
  },
}

const selectCardClassName =
  "w-full min-w-0 flex-1 gap-[12px] rounded-[18px] border border-[var(--greyscale-100)] bg-[var(--greyscale-25)] p-[24px] shadow-[0px_5px_5px_rgba(13,13,18,0.04),0px_4px_4px_rgba(13,13,18,0.02)] dark:border-[var(--greyscale-300)] [&_p:first-child]:text-[16px] [&_p:first-child]:font-semibold [&_p:first-child]:leading-[1.5] [&_p:first-child]:tracking-[0.32px]"

type PracticeSectionStartCardProps = {
  sectionType: SectionType
}

function PracticeSectionStartCard({ sectionType }: PracticeSectionStartCardProps) {
  const navigate = useNavigate()
  const practiceApi = useMemo(() => createPracticeApi(getSupabaseBrowserClient()), [])
  const { scaleFactor } = useAccommodations()
  const copy = sectionCopy[sectionType]

  const [starting, setStarting] = useState(false)
  const [loadingPool, setLoadingPool] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [poolTotal, setPoolTotal] = useState(0)
  const [sectionId, setSectionId] = useState("")
  const [timing, setTiming] = useState("unlimited")
  const [customize, setCustomize] = useState(false)
  const [showAnswers, setShowAnswers] = useState<SectionShowAnswers>("end")
  const [difficulty, setDifficulty] = useState<DrillDifficulty>("adaptive")
  const [sectionOptions, setSectionOptions] = useState<{ label: string; value: string }[]>([])
  const [sectionQuestionCountById, setSectionQuestionCountById] = useState<Record<string, number>>({})

  const loadPool = useCallback(async () => {
    setLoadingPool(true)
    try {
      const pool = await practiceApi.listSectionPool({
        sectionType,
        page: 1,
        pageSize: 50,
        sort: "newest",
      })
      const options = pool.sections.map((item) => ({
        label: formatSectionPoolLabel(item),
        value: item.id,
      }))
      const counts: Record<string, number> = {}
      for (const item of pool.sections) {
        counts[item.id] = item.questionCount
      }
      setSectionOptions(options)
      setSectionQuestionCountById(counts)
      setPoolTotal(pool.total)
      setSectionId((current) => {
        if (current && options.some((o) => o.value === current)) return current
        return options[0]?.value ?? ""
      })
    } catch {
      setSectionOptions([])
      setSectionQuestionCountById({})
      setPoolTotal(0)
      setSectionId("")
    } finally {
      setLoadingPool(false)
    }
  }, [practiceApi, sectionType])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPool()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadPool])

  async function handleStart() {
    if (!sectionId) return
    setStarting(true)
    setError(null)
    try {
      const out = await practiceApi.startSection({
        sectionId,
        timing: isValidDrillTiming(timing) ? timing : "unlimited",
        showAnswers: customize ? showAnswers : "end",
        difficulty: customize ? difficulty : "adaptive",
      })
      navigate(`/app/practice/sections/session/${out.session.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to start section")
    } finally {
      setStarting(false)
    }
  }

  const readyCount = sectionQuestionCountById[sectionId] ?? 0
  const timingQuestionCount = useMemo(() => {
    const fromSection = sectionQuestionCountById[sectionId]
    if (fromSection && fromSection > 0) return fromSection
    return sectionType === "RC" ? 27 : 25
  }, [sectionQuestionCountById, sectionId, sectionType])

  return (
    <section className="flex w-full flex-col gap-[24px] rounded-[20px] border border-[var(--greyscale-100)] bg-[var(--greyscale-0)] p-[24px]">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-center gap-[12px]">
          <SectionInitialBadge section={sectionType} variant="compact" />
          <div>
            <h2 className="text-[16px] font-semibold leading-[1.5] tracking-[0.32px] text-[var(--color-student-heading)]">
              {copy.title}
            </h2>
            <p className="m-0 text-[14px] font-semibold leading-[1.5] tracking-[0.28px] text-[var(--greyscale-500)]">
              {copy.countLabel}
            </p>
          </div>
        </div>
        <SectionBuildMyOwnHeader
          customize={customize}
          onCustomizeChange={setCustomize}
          readyCount={readyCount}
        />
      </div>

      <div className="flex flex-col gap-[24px] overflow-visible lg:flex-row">
        <DrillConfigSelectField
          className={selectCardClassName}
          label="Section"
          description={copy.sectionDescription}
          value={sectionId}
          onChange={setSectionId}
          options={sectionOptions}
          menuVariant="surface"
        />
        <DrillConfigField className={selectCardClassName} label="Pace" description="Choose your timing.">
          <DrillTimingMenu
            value={timing}
            onChange={setTiming}
            questionCount={timingQuestionCount}
            scaleFactor={scaleFactor}
            ariaLabel="Pace"
          />
        </DrillConfigField>
      </div>

      {customize ? (
        <SectionBuildMyOwnFields
          showAnswers={showAnswers}
          onShowAnswersChange={setShowAnswers}
          difficulty={difficulty}
          onDifficultyChange={setDifficulty}
          fieldClassName={selectCardClassName}
        />
      ) : null}

      {error ? (
        <p className="m-0 text-sm font-medium text-red-600" role="alert">
          {error}
        </p>
      ) : null}

      {poolTotal === 0 && !loadingPool ? (
        <p className="m-0 text-sm text-[var(--greyscale-500)]">
          No sections are available in your pool yet.
        </p>
      ) : null}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={starting || loadingPool || !sectionId || poolTotal === 0}
          className="inline-flex h-[48px] min-w-[172px] items-center justify-center rounded-[14px] border border-[#0b4e6e] bg-[var(--primary)] px-[16px] text-[16px] font-semibold leading-[1.5] tracking-[0.32px] text-white shadow-[0px_1px_1px_rgba(13,13,18,0.06)] disabled:cursor-not-allowed disabled:opacity-60"
          onClick={() => void handleStart()}
        >
          {starting ? "Starting…" : copy.startLabel}
        </button>
      </div>
    </section>
  )
}

export { PracticeSectionStartCard }
