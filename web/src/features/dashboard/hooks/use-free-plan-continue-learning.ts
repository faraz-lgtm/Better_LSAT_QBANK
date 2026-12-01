import { useEffect, useMemo, useState } from "react"

import {
  continueLearningFallback,
  mapContinueLearning,
  type ContinueLearningView,
} from "@/features/dashboard/lib/map-continue-learning"
import { normalizeCurriculum } from "@/features/prep-course/lib/prep-course-format"
import { PREP_COURSE_ESSENTIALS_SLUG } from "@/features/prep-course/lib/prep-course-nav"
import { createPrepCourseApi } from "@/lib/api/prep-course"
import { getSupabaseBrowserClient } from "@/lib/supabase/client"

export type UseFreePlanContinueLearningResult = {
  loading: boolean
  view: ContinueLearningView
}

export function useFreePlanContinueLearning(): UseFreePlanContinueLearningResult {
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<ContinueLearningView>(() => continueLearningFallback())

  const prepCourseApi = useMemo(() => {
    try {
      return createPrepCourseApi(getSupabaseBrowserClient())
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    let alive = true
    if (!prepCourseApi) {
      setView(continueLearningFallback())
      setLoading(false)
      return
    }

    ;(async () => {
      try {
        // Full hydrate so module cards match the courses page progress rings.
        const data = await prepCourseApi.getCourse(PREP_COURSE_ESSENTIALS_SLUG, { hydrate: "all" })
        if (!alive) return
        const curriculum = normalizeCurriculum(data.curriculum, data.lessons, data.course.id)
        setView(
          mapContinueLearning({
            course: data.course,
            curriculum,
            completedLessonSlugs: data.completedLessonSlugs ?? [],
            moduleStats: data.moduleStats ?? [],
            limitFreeAccess: true,
          }),
        )
      } catch {
        if (alive) setView(continueLearningFallback())
      } finally {
        if (alive) setLoading(false)
      }
    })()

    return () => {
      alive = false
    }
  }, [prepCourseApi])

  return { loading, view }
}
