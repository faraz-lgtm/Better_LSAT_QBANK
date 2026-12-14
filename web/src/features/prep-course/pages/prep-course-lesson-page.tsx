import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation, useMatch, useNavigate, useParams } from "react-router-dom"

import { useStudentEntitlementOptional } from "@/features/app-shell/student-entitlement-context"
import { useGuestPremiumAccount } from "@/features/guest/premium/guest-premium-account"
import { useGuestPricingModal } from "@/features/guest/pricing/guest-pricing-modal-provider"
import { ActiveDrillStartScreen } from "@/features/prep-course/components/active-drill/active-drill-start-screen"
import { PrepCourseLessonFooter } from "@/features/prep-course/components/prep-course-lesson-footer"
import { PrepCourseLessonPanel } from "@/features/prep-course/components/prep-course-lesson-panel"
import { PrepCourseLessonSidebar } from "@/features/prep-course/components/prep-course-lesson-sidebar"
import {
  countCompletedLessons,
  findLessonSectionContext,
  formatRemainingHoursLabel,
  incompleteDurationMinutes,
  lessonProgressPercent,
  nextCurriculumLessonSlug,
  nextLessonSlug,
  normalizeCurriculum,
  prepCourseDisplayTitle,
  prevLessonSlug,
  resolveDrillLessonType,
  shouldFlattenModuleSections,
  isResolvedPrepCourseDrillLesson,
} from "@/features/prep-course/lib/prep-course-format"
import { mergeActiveDrillAttemptBlindReview } from "@/features/prep-course/lib/merge-drill-blind-review-attempt"
import {
  isLoadedLessonMatchingUrl,
  resolveActiveDrillLessonEntry,
  resolveDisplayedActiveDrillAttempt,
  withActiveDrillResultsQuery,
} from "@/features/prep-course/lib/active-drill-results-query"
import {
  activeDrillStartPath,
  resolveLessonDrillStartAction,
  startLessonDrillRequest,
} from "@/features/prep-course/lib/start-lesson-drill-request"
import { isPrepCourseComingSoonSlug } from "@/features/prep-course/lib/prep-course-nav"
import {
  collectLockedLessonSlugsForFreePlan,
  isPrepCourseLessonLockedForFreePlan,
  shouldLimitFreePrepCourseAccess,
} from "@/features/prep-course/lib/prep-course-free-access"
import { usePrepCourseBookmarks } from "@/features/prep-course/lib/use-prep-course-bookmarks"
import { PrepCourseComingSoonPage } from "@/features/prep-course/pages/prep-course-coming-soon-page"
import { StudentMain } from "@/features/student/components/student-main"
import { StudentPageLoader } from "@/features/student/components/student-page-loader"
import { AnalyticsEvent, captureEvent } from "@/lib/analytics/posthog"
import { createPracticeApi } from "@/lib/api/practice"
import {
  createPrepCourseApi,
  type PrepCourse,
  type PrepCourseBookmarks,
  type PrepCourseCurriculum,
  type PrepLesson,
  type PrepLessonActiveDrillAttempt,
  type PrepLessonLinkedQuestionRef,
} from "@/lib/api/prep-course"
import { getSupabaseBrowserClient } from "@/lib/supabase/client"
import { formatSupabaseCallError } from "@/lib/supabase/format-call-error"
import { cn } from "@/lib/utils"

/** White course column on Primary/0 page canvas — no paper border */
const PREP_COURSE_LESSON_CONTENT_CARD_CLASS =
  "flex min-w-0 w-full flex-col self-start overflow-hidden rounded-[20px] bg-[var(--greyscale-0)]"

const PREP_COURSE_LESSON_CARD_WIDTH_CLASS = "mx-auto w-full max-w-[960px]"

const PREP_COURSE_LESSON_WITH_SIDEBAR_WIDTH_CLASS =
  "mx-auto w-full max-w-full md:max-w-[calc(960px+320px+24px)]"

/** Mobile: full-width All Lessons sheet with explicit height (avoids flex min-h-0 collapse → blank screen). Desktop: 320px rail. */
const PREP_COURSE_LESSON_SIDEBAR_SHELL_CLASS =
  "prep-course-lesson-sidebar-shell sticky top-0 flex w-full shrink-0 flex-col self-stretch overflow-hidden max-md:h-[calc(var(--app-svh)-var(--nav-shell-height)-132px)] md:w-[320px] md:self-start"

const PREP_COURSE_LESSON_SIDEBAR_HEIGHT_CLASS =
  "flex h-full min-h-0 w-full flex-col overflow-hidden md:h-auto md:max-h-[calc(var(--app-svh)-var(--nav-shell-height)-120px)]"

function PrepCourseLessonPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { courseSlug: courseSlugParam, lessonSlug: lessonSlugParam } = useParams<{
    courseSlug: string
    lessonSlug: string
  }>()
  const isStartScreen = Boolean(
    useMatch({ path: "/app/prep-course/:courseSlug/:lessonSlug/start", end: true }),
  )
  const courseSlug = courseSlugParam?.trim() ?? ""
  const lessonSlug = lessonSlugParam?.trim() ?? ""
  const paramsValid = courseSlug.length > 0 && lessonSlug.length > 0
  const comingSoon = isPrepCourseComingSoonSlug(courseSlug)
  const entitlement = useStudentEntitlementOptional()
  const premiumAccount = useGuestPremiumAccount()
  const { openLockedContentModal } = useGuestPricingModal()
  const limitFreeAccess = shouldLimitFreePrepCourseAccess({
    hasActiveCore: entitlement?.entitlement?.hasActiveCore,
    accessState: entitlement?.entitlement?.accessState ?? null,
    hasGuestPremiumAccount: Boolean(premiumAccount),
  })
  const entitlementReady = !entitlement?.loading
  const [course, setCourse] = useState<PrepCourse | null>(null)
  const [curriculum, setCurriculum] = useState<PrepCourseCurriculum>({ modules: [] })
  const [lesson, setLesson] = useState<PrepLesson | null>(null)
  const [linkedQuestionRefs, setLinkedQuestionRefs] = useState<PrepLessonLinkedQuestionRef[]>([])
  const [activeDrillAttempt, setActiveDrillAttempt] = useState<PrepLessonActiveDrillAttempt | null>(null)
  const [lessons, setLessons] = useState<PrepLesson[]>([])
  const [completedLessonSlugs, setCompletedLessonSlugs] = useState<Set<string>>(() => new Set())
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [savingComplete, setSavingComplete] = useState(false)
  const [startingDrill, setStartingDrill] = useState(false)
  const [drillStartError, setDrillStartError] = useState<string | null>(null)
  const [showSidebar, setShowSidebar] = useState(false)
  const lessonContentRef = useRef<HTMLDivElement>(null)
  const [initialBookmarks, setInitialBookmarks] = useState<PrepCourseBookmarks | null>(null)

  const prepCourseApi = useMemo(() => {
    try {
      return createPrepCourseApi(getSupabaseBrowserClient())
    } catch {
      return null
    }
  }, [])

  const { isLessonBookmarked, setLessonBookmarked } = usePrepCourseBookmarks({
    courseId: course?.id,
    courseSlug,
    prepCourseApi,
    initialBookmarks,
  })

  const practiceApi = useMemo(() => {
    try {
      return createPracticeApi(getSupabaseBrowserClient())
    } catch {
      return null
    }
  }, [])

  const lessonContext = useMemo(
    () => (lesson ? findLessonSectionContext(curriculum, lesson.slug) : null),
    [curriculum, lesson],
  )

  const sidebarLessons = useMemo(
    () => lessonContext?.section.lessons ?? lessons,
    [lessonContext, lessons],
  )

  const sectionProgressPercent = useMemo(() => {
    const total = sidebarLessons.length
    const completed = countCompletedLessons(sidebarLessons, completedLessonSlugs)
    return lessonProgressPercent(completed, total)
  }, [completedLessonSlugs, sidebarLessons])

  const sectionTitle = useMemo(() => {
    if (lessonContext) {
      const { module, section } = lessonContext
      if (shouldFlattenModuleSections(module) && section.title === "General") {
        return module.title
      }
      return section.title
    }
    return course ? prepCourseDisplayTitle(course) : "Lessons"
  }, [course, lessonContext])

  const sectionRemainingLabel = useMemo(() => {
    const remaining = incompleteDurationMinutes(sidebarLessons, completedLessonSlugs)
    return formatRemainingHoursLabel(remaining).replace(" left", " left in section")
  }, [completedLessonSlugs, sidebarLessons])

  const sectionSubtitle = useMemo(() => {
    if (!lesson) return null
    return sectionTitle
  }, [lesson, sectionTitle])

  const lessonSequence = useMemo(() => {
    if (!lesson) return null
    const total = sidebarLessons.length
    if (total <= 0) return null
    const idx = sidebarLessons.findIndex((row) => row.slug === lesson.slug)
    const current = idx >= 0 ? idx + 1 : 1
    return { current, total }
  }, [lesson, sidebarLessons])

  const moduleLessonLine = useMemo(() => {
    if (!lessonContext || !lessonSequence) return null
    const moduleNumber = curriculum.modules.findIndex((mod) => mod.id === lessonContext.module.id) + 1
    const safeModuleNumber = moduleNumber > 0 ? moduleNumber : 1
    return `Module ${safeModuleNumber} · Lesson ${lessonSequence.current} of ${lessonSequence.total}`
  }, [curriculum.modules, lessonContext, lessonSequence])

  const lockedLessonSlugs = useMemo(
    () => collectLockedLessonSlugsForFreePlan(curriculum, courseSlug, limitFreeAccess),
    [courseSlug, curriculum, limitFreeAccess],
  )

  const prevSlug = useMemo(
    () => (lesson ? prevLessonSlug(sidebarLessons, lesson.slug) : null),
    [lesson, sidebarLessons],
  )

  const nextSlug = useMemo(
    () => (lesson ? nextLessonSlug(sidebarLessons, lesson.slug) : null),
    [lesson, sidebarLessons],
  )

  useEffect(() => {
    let alive = true
    async function load() {
      if (comingSoon) {
        if (alive) setLoading(false)
        return
      }
      if (!paramsValid) return
      if (!entitlementReady) return
      if (!prepCourseApi) {
        if (alive) {
          setError("Supabase env is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.")
          setLoading(false)
        }
        return
      }
      if (!lessonSlug) {
        if (alive) setLoading(false)
        return
      }
      if (alive) {
        setLoading(true)
        setError(null)
        setCourse(null)
        setLessons([])
        setLesson(null)
        setLinkedQuestionRefs([])
        setActiveDrillAttempt(null)
      }
      let redirected = false
      try {
        const courseData = await prepCourseApi.getCourse(courseSlug, { hydrate: "all" })
        if (!alive) return
        const normalized = normalizeCurriculum(courseData.curriculum, courseData.lessons, courseData.course.id)
        if (isPrepCourseLessonLockedForFreePlan(normalized, courseSlug, lessonSlug, limitFreeAccess)) {
          redirected = true
          openLockedContentModal("courses")
          navigate(`/app/prep-course/${courseSlug}`, { replace: true })
          return
        }
        const lessonData = await prepCourseApi.getLesson(courseSlug, lessonSlug)
        if (!alive) return
        setCourse(courseData.course)
        setLessons(courseData.lessons)
        setCurriculum(normalized)
        setCompletedLessonSlugs(new Set(courseData.completedLessonSlugs ?? []))
        setInitialBookmarks(lessonData.bookmarks ?? courseData.bookmarks ?? { moduleIds: [], lessonSlugs: [] })
        setLesson(lessonData.lesson)
        setLinkedQuestionRefs(lessonData.linkedQuestionRefs ?? [])
        const mergedAttempt = await mergeActiveDrillAttemptBlindReview(lessonData.activeDrillAttempt ?? null, {
          lessonId: lessonData.lesson.id,
          getDrillSession: practiceApi
            ? (id) => practiceApi.getDrillSession(id).then((data) => ({ session: data.session }))
            : undefined,
        })
        setActiveDrillAttempt(mergedAttempt)
      } catch (e) {
        if (!alive) return
        const message = e instanceof Error ? e.message : "Failed to load lesson"
        const isPaywall = /subscribe to access this prep course content/i.test(message)
        if (isPaywall) {
          redirected = true
          openLockedContentModal("courses")
          navigate(`/app/prep-course/${courseSlug}`, { replace: true })
          return
        }
        setError(message)
      } finally {
        if (alive && !redirected) setLoading(false)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [comingSoon, paramsValid, courseSlug, lessonSlug, prepCourseApi, practiceApi, location.key, entitlementReady, limitFreeAccess, navigate, openLockedContentModal])

  useEffect(() => {
    setDrillStartError(null)
    lessonContentRef.current?.closest("section")?.scrollTo({ top: 0 })
  }, [lessonSlug, isStartScreen])

  useEffect(() => {
    if (!course || !lesson || loading) return
    // URL already moved (Next / Mark Complete) but state still holds the prior lesson.
    if (!isLoadedLessonMatchingUrl({ urlLessonSlug: lessonSlug, loadedLessonSlug: lesson.slug })) {
      return
    }
    if (isStartScreen && resolveDrillLessonType(lesson) !== "active_drill") {
      navigate(`/app/prep-course/${course.slug}/${lesson.slug}`, { replace: true })
      return
    }
    if (resolveDrillLessonType(lesson) !== "active_drill") return
    const entry = resolveActiveDrillLessonEntry({
      isStartScreen,
      search: location.search,
      hasAttempt: Boolean(activeDrillAttempt),
    })
    if (entry === "start") {
      navigate(activeDrillStartPath(course.slug, lesson.slug), { replace: true })
      return
    }
    if (entry === "results") {
      navigate(withActiveDrillResultsQuery(`/app/prep-course/${course.slug}/${lesson.slug}`), {
        replace: true,
      })
    }
  }, [
    activeDrillAttempt,
    course,
    isStartScreen,
    lesson,
    lessonSlug,
    loading,
    location.search,
    navigate,
  ])

  const handleReviewDrill = useCallback(() => {
    lessonContentRef.current?.closest("section")?.scrollTo({ top: 0, behavior: "smooth" })
  }, [])

  const handleStartDrill = useCallback(async () => {
    if (!lesson || !course || startingDrill) return
    if (resolveLessonDrillStartAction(lesson, isStartScreen) === "open-start-screen") {
      navigate(activeDrillStartPath(course.slug, lesson.slug))
      return
    }
    if (!practiceApi) {
      const msg = "Practice API is unavailable. Check Supabase env configuration."
      setDrillStartError(msg)
      setError(msg)
      return
    }
    setStartingDrill(true)
    setDrillStartError(null)
    setError(null)
    try {
      const { session } = await practiceApi.startLessonDrill(startLessonDrillRequest(lesson, linkedQuestionRefs))
      const returnTo = withActiveDrillResultsQuery(`/app/prep-course/${course.slug}/${lesson.slug}`)
      navigate(`/app/practice/drills/session/${session.id}?returnTo=${encodeURIComponent(returnTo)}`)
    } catch (e) {
      const msg = e instanceof Error ? formatSupabaseCallError(e) : "Failed to start drill"
      setDrillStartError(msg)
      setError(msg)
    } finally {
      setStartingDrill(false)
    }
  }, [course, isStartScreen, lesson, linkedQuestionRefs, navigate, practiceApi, startingDrill])

  if (comingSoon) {
    return <PrepCourseComingSoonPage />
  }

  if (!paramsValid) {
    return (
      <StudentMain>
        <p className="text-sm text-[#95122b]">Invalid lesson link. A course and lesson slug are required in the URL.</p>
      </StudentMain>
    )
  }

  async function handleMarkComplete() {
    if (!lesson || !course || !prepCourseApi || savingComplete) return
    setSavingComplete(true)
    setError(null)
    try {
      const { completedLessonSlugs: slugs } = await prepCourseApi.completeLesson(course.slug, lesson.slug)
      captureEvent(AnalyticsEvent.prepCourseLessonCompleted, {
        lesson_id: lesson.id,
        lesson_slug: lesson.slug,
        course_slug: course.slug,
      })
      setCompletedLessonSlugs(new Set(slugs))
      // Use curriculum order (module → section → lesson). Flat `lessons` from the
      // outline RPC can interleave modules by per-module sort_order and falsely
      // treat the next free Kickoff lesson as a locked later-module lesson.
      const nextSlug = nextCurriculumLessonSlug(curriculum, lesson.slug)
      if (nextSlug && isPrepCourseLessonLockedForFreePlan(curriculum, course.slug, nextSlug, limitFreeAccess)) {
        openLockedContentModal("courses")
        return
      }
      if (nextSlug) {
        navigate(`/app/prep-course/${course.slug}/${nextSlug}`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save lesson progress")
    } finally {
      setSavingComplete(false)
    }
  }

  if (loading) {
    return (
      <StudentMain contentClassName="flex min-h-0 flex-1 flex-col">
        <StudentPageLoader centered className="min-h-0 flex-1" label="Loading lesson…" />
      </StudentMain>
    )
  }

  if (!course || !lesson) {
    return (
      <StudentMain>
        <p className="text-sm text-[#95122b]">{error ?? "Lesson not found."}</p>
        <Link to="/app/prep-course" className="mt-3 inline-block text-sm font-medium text-[var(--primary)]">
          Back to courses
        </Link>
      </StudentMain>
    )
  }

  const showActiveDrillStart =
    isStartScreen && resolveDrillLessonType(lesson) === "active_drill"
  const lessonActiveDrillAttempt = resolveDisplayedActiveDrillAttempt(
    resolveDrillLessonType(lesson),
    activeDrillAttempt,
    location.search,
  )
  const isDrillResultsView = Boolean(
    !showActiveDrillStart &&
      lessonActiveDrillAttempt &&
      isResolvedPrepCourseDrillLesson(lesson),
  )
  const useSplitDrillLayout = Boolean(isDrillResultsView && showSidebar)

  const lessonPanelProps = {
    course,
    lesson,
    linkedQuestionRefs,
    activeDrillAttempt: lessonActiveDrillAttempt,
    sectionSubtitle,
    moduleLessonLine,
    lessonSequence,
    onReviewDrill: handleReviewDrill,
    onStartDrill: () => void handleStartDrill(),
    startingDrill,
    drillStartError,
    lessonBookmarked: isLessonBookmarked(lesson.slug),
    onToggleLessonBookmark: (next: boolean) => setLessonBookmarked(lesson.slug, next),
  }

  return (
    <StudentMain layout="locked" fullBleed contentClassName="bg-[var(--primary-0)] px-0 pb-0">
      <div className="prep-course-lesson-shell flex min-h-0 min-w-0 max-w-full flex-1 flex-col overflow-hidden bg-[var(--primary-0)]">
        {error ? <p className="mb-4 shrink-0 text-xs text-[#95122b]">{error}</p> : null}

        <section className="prep-course-lesson-frame practice-session-card flex min-h-0 min-w-0 max-w-full flex-1 flex-col overflow-y-auto">
          <div
            className={cn(
              "practice-session-body flex min-h-0 min-w-0 w-full max-w-full flex-col bg-[var(--primary-0)] px-4 pb-3",
              useSplitDrillLayout
                ? cn("flex-col", showSidebar && "practice-session-body--with-sidebar")
                : showSidebar
                  ? cn(
                      // Mobile: full-width All Lessons sheet. md+: side-by-side rail.
                      "practice-session-body--with-sidebar flex-col items-stretch gap-4 md:flex-row md:items-start md:justify-center md:gap-6",
                      PREP_COURSE_LESSON_WITH_SIDEBAR_WIDTH_CLASS,
                    )
                  : "flex-col items-center",
            )}
          >
            {useSplitDrillLayout ? (
              <div
                ref={lessonContentRef}
                className="flex min-w-0 w-full flex-col gap-6 overflow-x-clip"
              >
                <div
                  className={cn(
                    PREP_COURSE_LESSON_CARD_WIDTH_CLASS,
                    "w-full",
                    showSidebar && "max-md:hidden",
                  )}
                >
                  <PrepCourseLessonPanel {...lessonPanelProps} drillResultsPart="cards" sidebarAdjacent={false} />
                </div>
                <div
                  className={cn(
                    PREP_COURSE_LESSON_WITH_SIDEBAR_WIDTH_CLASS,
                    "flex min-w-0 flex-col gap-4 md:flex-row md:gap-6",
                  )}
                >
                  <div
                    className={cn(
                      PREP_COURSE_LESSON_CARD_WIDTH_CLASS,
                      "min-w-0 flex-1",
                      showSidebar && "max-md:hidden",
                    )}
                  >
                    <PrepCourseLessonPanel
                      {...lessonPanelProps}
                      drillResultsPart="below"
                      sidebarAdjacent
                    />
                  </div>
                  <div className={PREP_COURSE_LESSON_SIDEBAR_SHELL_CLASS}>
                    <div className={PREP_COURSE_LESSON_SIDEBAR_HEIGHT_CLASS}>
                      <PrepCourseLessonSidebar
                        lessons={sidebarLessons}
                        activeLessonSlug={lesson.slug}
                        completedLessonSlugs={completedLessonSlugs}
                        lockedLessonSlugs={lockedLessonSlugs}
                        progressPercent={sectionProgressPercent}
                        sectionTitle={sectionTitle}
                        sectionSubtitle={sectionRemainingLabel}
                        onSelectLesson={(slug) => navigate(`/app/prep-course/${course.slug}/${slug}`)}
                        onLockedLessonClick={() => openLockedContentModal("courses")}
                        onClose={() => setShowSidebar(false)}
                      />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div
                  className={cn(
                    isDrillResultsView ? null : PREP_COURSE_LESSON_CONTENT_CARD_CLASS,
                    PREP_COURSE_LESSON_CARD_WIDTH_CLASS,
                    "w-full",
                    !showSidebar && "mx-auto",
                    showSidebar && "max-md:hidden",
                  )}
                >
                  {showActiveDrillStart ? (
                    <div ref={lessonContentRef}>
                      <ActiveDrillStartScreen
                        lesson={lesson}
                        moduleLessonLine={moduleLessonLine}
                        sectionSubtitle={sectionSubtitle}
                        lessonSequence={lessonSequence}
                        lessonBookmarked={isLessonBookmarked(lesson.slug)}
                        onToggleLessonBookmark={(next) => setLessonBookmarked(lesson.slug, next)}
                        onStartDrill={() => void handleStartDrill()}
                        startingDrill={startingDrill}
                        drillStartError={drillStartError}
                      />
                    </div>
                  ) : (
                    <PrepCourseLessonPanel
                      {...lessonPanelProps}
                      contentScrollRef={lessonContentRef}
                      inLessonCard
                    />
                  )}
                </div>

                {showSidebar ? (
                  <div className={PREP_COURSE_LESSON_SIDEBAR_SHELL_CLASS}>
                    <div className={PREP_COURSE_LESSON_SIDEBAR_HEIGHT_CLASS}>
                      <PrepCourseLessonSidebar
                        lessons={sidebarLessons}
                        activeLessonSlug={lesson.slug}
                        completedLessonSlugs={completedLessonSlugs}
                        lockedLessonSlugs={lockedLessonSlugs}
                        progressPercent={sectionProgressPercent}
                        sectionTitle={sectionTitle}
                        sectionSubtitle={sectionRemainingLabel}
                        onSelectLesson={(slug) => navigate(`/app/prep-course/${course.slug}/${slug}`)}
                        onLockedLessonClick={() => openLockedContentModal("courses")}
                        onClose={() => setShowSidebar(false)}
                      />
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </section>

        <PrepCourseLessonFooter
          showSidebar={showSidebar}
          onToggleSidebar={() => setShowSidebar((v) => !v)}
          onBackToCourseModule={() =>
            navigate(`/app/prep-course/${course.slug}`, { state: { activeLessonSlug: lesson.slug } })
          }
          onPrev={() => {
            if (prevSlug) navigate(`/app/prep-course/${course.slug}/${prevSlug}`)
          }}
          onNext={() => {
            if (!nextSlug) return
            if (isPrepCourseLessonLockedForFreePlan(curriculum, course.slug, nextSlug, limitFreeAccess)) {
              openLockedContentModal("courses")
              return
            }
            navigate(`/app/prep-course/${course.slug}/${nextSlug}`)
          }}
          prevDisabled={!prevSlug}
          nextDisabled={!nextSlug}
          onMarkComplete={() => void handleMarkComplete()}
          markCompleteDisabled={savingComplete}
        />
      </div>
    </StudentMain>
  )
}

export { PrepCourseLessonPage }
