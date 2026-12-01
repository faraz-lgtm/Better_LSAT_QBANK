import {
  isPrepCourseModuleLockedForFreePlan,
} from "@/features/prep-course/lib/prep-course-free-access"
import {
  countCompletedLessons,
  formatDurationLabel,
  formatTotalHoursLabel,
  lessonProgressPercent,
  moduleLessonCount,
  prepCourseDisplayTitle,
  sectionDurationMinutes,
  totalDurationMinutes,
  type PrepCourseCurriculumStats,
} from "@/features/prep-course/lib/prep-course-format"
import type {
  PrepCourse,
  PrepCourseCurriculum,
  PrepCourseModule,
  PrepCourseModuleLessonStats,
  PrepLesson,
} from "@/lib/api/prep-course"

export type ContinueLearningModuleCard = {
  id: string
  title: string
  kind: "progress" | "locked"
  lessonsDone: number
  lessonsTotal: number
  progressPercent: number
}

export type ContinueLearningView = {
  courseTitle: string
  moduleCount: number
  lessonCount: number
  totalMinutes: number
  progressPercent: number
  completedLessonCount: number
  statusLabel: string
  ctaLabel: string
  focusModuleTitle: string | null
  focusLessonTitle: string | null
  focusActionLabel: string
  focusSectionMinutesLabel: string | null
  modules: ContinueLearningModuleCard[]
}

function flattenModuleLessons(mod: PrepCourseModule): PrepLesson[] {
  return mod.sections.flatMap((section) => section.lessons)
}

function flattenCurriculumLessons(curriculum: PrepCourseCurriculum): PrepLesson[] {
  return curriculum.modules.flatMap(flattenModuleLessons)
}

function statsFromModuleStats(
  curriculum: PrepCourseCurriculum,
  moduleStats: PrepCourseModuleLessonStats[],
): PrepCourseCurriculumStats {
  if (moduleStats.length === 0) {
    let sectionCount = 0
    let lessonCount = 0
    let totalMinutes = 0
    for (const mod of curriculum.modules) {
      sectionCount += mod.sections.length
      for (const section of mod.sections) {
        lessonCount += section.lessons.length
        totalMinutes += sectionDurationMinutes(section)
      }
    }
    return {
      moduleCount: curriculum.modules.length,
      sectionCount,
      lessonCount,
      totalMinutes,
    }
  }
  return {
    moduleCount: curriculum.modules.length,
    sectionCount: curriculum.modules.reduce((sum, mod) => sum + mod.sections.length, 0),
    lessonCount: moduleStats.reduce((sum, row) => sum + row.lessonCount, 0),
    totalMinutes: moduleStats.reduce((sum, row) => sum + row.totalMinutes, 0),
  }
}

function findNextIncompleteLesson(
  curriculum: PrepCourseCurriculum,
  completed: Set<string>,
  courseSlug: string,
  limitFreeAccess: boolean,
): { module: PrepCourseModule; lesson: PrepLesson; sectionMinutes: number } | null {
  for (const mod of curriculum.modules) {
    if (isPrepCourseModuleLockedForFreePlan(courseSlug, mod, limitFreeAccess)) continue
    for (const section of mod.sections) {
      for (const lesson of section.lessons) {
        if (completed.has(lesson.slug)) continue
        return {
          module: mod,
          lesson,
          sectionMinutes: sectionDurationMinutes(section),
        }
      }
    }
  }
  return null
}

function moduleLessonTotal(
  mod: PrepCourseModule,
  moduleStats: PrepCourseModuleLessonStats[],
): number {
  const fromCurriculum = moduleLessonCount(mod)
  if (fromCurriculum > 0) return fromCurriculum
  return moduleStats.find((row) => row.moduleId === mod.id)?.lessonCount ?? 0
}

export function mapContinueLearning(input: {
  course: PrepCourse
  curriculum: PrepCourseCurriculum
  completedLessonSlugs: string[]
  moduleStats?: PrepCourseModuleLessonStats[]
  limitFreeAccess?: boolean
}): ContinueLearningView {
  const completed = new Set(input.completedLessonSlugs)
  const limitFreeAccess = input.limitFreeAccess ?? true
  const moduleStats = input.moduleStats ?? []
  const stats = statsFromModuleStats(input.curriculum, moduleStats)
  const allLessons = flattenCurriculumLessons(input.curriculum)
  const lessonCount = stats.lessonCount > 0 ? stats.lessonCount : allLessons.length
  // When every module is hydrated, count against the curriculum tree (matches courses page).
  // Otherwise trust the API completed-slug list length against moduleStats totals.
  const fullyHydrated = allLessons.length > 0 && allLessons.length >= lessonCount
  const completedLessonCount = fullyHydrated
    ? countCompletedLessons(allLessons, completed)
    : Math.min(completed.size, lessonCount || completed.size)
  const progressPercent = lessonProgressPercent(completedLessonCount, lessonCount)
  const totalMinutes =
    stats.totalMinutes > 0 ? stats.totalMinutes : totalDurationMinutes(allLessons)

  const next = findNextIncompleteLesson(
    input.curriculum,
    completed,
    input.course.slug,
    limitFreeAccess,
  )

  let statusLabel: string
  if (progressPercent <= 0) {
    statusLabel = `Not started yet · ${formatTotalHoursLabel(totalMinutes)} total`
  } else if (progressPercent >= 100) {
    statusLabel = `Completed · ${formatTotalHoursLabel(totalMinutes)} total`
  } else {
    statusLabel = `${progressPercent}% complete · ${formatTotalHoursLabel(totalMinutes)} total`
  }

  const modules: ContinueLearningModuleCard[] = input.curriculum.modules.map((mod) => {
    const lessons = flattenModuleLessons(mod)
    const lessonsTotal = moduleLessonTotal(mod, moduleStats)
    const locked = isPrepCourseModuleLockedForFreePlan(input.course.slug, mod, limitFreeAccess)
    const lessonsDone = locked
      ? 0
      : lessons.length > 0
        ? countCompletedLessons(lessons, completed)
        : 0
    const progressPercentForModule = locked
      ? 0
      : lessonProgressPercent(lessonsDone, lessonsTotal)

    return {
      id: mod.id,
      title: mod.title,
      kind: locked ? "locked" : "progress",
      lessonsDone,
      lessonsTotal,
      progressPercent: progressPercentForModule,
    }
  })

  const focusModuleTitle = next?.module.title ?? input.curriculum.modules[0]?.title ?? null
  const focusLessonTitle = next?.lesson.title ?? null
  const focusActionLabel =
    progressPercent <= 0 ? "Start with:" : progressPercent >= 100 ? "Finished:" : "Continue with:"
  const focusSectionMinutesLabel =
    next && next.sectionMinutes > 0
      ? `${progressPercent <= 0 ? "First section takes about" : "Next section takes about"} ${formatDurationLabel(next.sectionMinutes)}`
      : null

  return {
    courseTitle: prepCourseDisplayTitle(input.course),
    moduleCount: stats.moduleCount,
    lessonCount,
    totalMinutes,
    progressPercent,
    completedLessonCount,
    statusLabel,
    ctaLabel: progressPercent <= 0 ? "Start course" : progressPercent >= 100 ? "Review course" : "Continue course",
    focusModuleTitle,
    focusLessonTitle,
    focusActionLabel,
    focusSectionMinutesLabel,
    modules,
  }
}

/** Fallback when API is unavailable — preserves prior static marketing copy. */
export function continueLearningFallback(): ContinueLearningView {
  return {
    courseTitle: "LSAT Essentials Course",
    moduleCount: 5,
    lessonCount: 122,
    totalMinutes: 36 * 60,
    progressPercent: 0,
    completedLessonCount: 0,
    statusLabel: "Not started yet · 36 hrs total",
    ctaLabel: "Start course",
    focusModuleTitle: "The Kickoff",
    focusLessonTitle: "Welcome to the Arena",
    focusActionLabel: "Start with:",
    focusSectionMinutesLabel: "First section takes about 36 min",
    modules: [
      {
        id: "kickoff",
        title: "The Kickoff",
        kind: "progress",
        lessonsDone: 0,
        lessonsTotal: 8,
        progressPercent: 0,
      },
      {
        id: "anatomy",
        title: "The Anatomy of an Argument",
        kind: "progress",
        lessonsDone: 0,
        lessonsTotal: 25,
        progressPercent: 0,
      },
      {
        id: "language",
        title: "The LSAT Language",
        kind: "locked",
        lessonsDone: 0,
        lessonsTotal: 24,
        progressPercent: 0,
      },
      {
        id: "diagramming",
        title: "Diagramming Mastery",
        kind: "locked",
        lessonsDone: 0,
        lessonsTotal: 42,
        progressPercent: 0,
      },
      {
        id: "informal",
        title: "The Land of Informal Logic",
        kind: "locked",
        lessonsDone: 0,
        lessonsTotal: 23,
        progressPercent: 0,
      },
    ],
  }
}
