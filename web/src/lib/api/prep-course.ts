import type { SupabaseClient } from "@supabase/supabase-js"

import { throwIfEdgeInvokeFailed } from "@/lib/api/edge-invoke-error"

export type PrepCourse = {
  id: string
  slug: string
  title: string
  description: string | null
  is_published: boolean
  created_at: string
  updated_at: string
}

export type PrepLesson = {
  id: string
  course_id: string
  section_id?: string
  slug: string
  title: string
  lesson_type: "video" | "text" | "video_text" | "active_drill" | "adaptive_drill" | "rep_work"
  sort_order: number
  summary: string | null
  duration_minutes: number | null
  video_url: string | null
  text_content: string | null
  is_published: boolean
  created_at: string
  updated_at: string
}

export type PrepLessonLinkedQuestionRef = {
  question_id: string
  question_number: number | null
  prep_test_module_id: string | null
  prep_test_title: string | null
  section_number: number | null
  section_type: string | null
  section_title: string | null
}

export type PrepLessonDrillBlindReviewAttempt = {
  rawScore: number
  completedAt: string
  answers: Array<{
    questionId: string
    selectedAnswer: string
    isCorrect: boolean
  }>
}

export type PrepLessonActiveDrillAttempt = {
  sessionId: string
  completedAt: string
  rawScore: number
  questionCount: number
  elapsedSeconds: number
  answers: Array<{
    questionId: string
    selectedAnswer: string
    isCorrect: boolean
  }>
  blindReview: PrepLessonDrillBlindReviewAttempt | null
}

export type PrepCourseSection = {
  id: string
  module_id: string
  title: string
  sort_order: number
  duration_minutes: number | null
  lessons: PrepLesson[]
}

export type PrepCourseModule = {
  id: string
  course_id: string
  title: string
  sort_order: number
  duration_minutes: number | null
  sections: PrepCourseSection[]
}

export type PrepCourseCurriculum = {
  modules: PrepCourseModule[]
}

export type PrepCourseModuleLessonStats = {
  moduleId: string
  lessonCount: number
  totalMinutes: number
}

export type PrepCourseBookmarks = {
  moduleIds: string[]
  lessonSlugs: string[]
}

type GetCourseResult = {
  course: PrepCourse
  lessons: PrepLesson[]
  curriculum?: PrepCourseCurriculum
  completedLessonSlugs?: string[]
  bookmarks?: PrepCourseBookmarks
  hydratedModuleIds?: string[]
  moduleStats?: PrepCourseModuleLessonStats[]
}

/** Dedupe concurrent identical outline fetches across remounts (React Strict Mode). */
const inflightGetCourse = new Map<string, Promise<GetCourseResult>>()

export function createPrepCourseApi(supabase: SupabaseClient) {
  async function invokePrepCourseFn<T>(
    functionName: string,
    options: Parameters<SupabaseClient["functions"]["invoke"]>[1],
  ): Promise<{ data: T | null; error: unknown }> {
    const maybeAuth = (
      supabase as unknown as {
        auth?: { getSession?: () => Promise<{ data: { session: { access_token?: string } | null } }> }
      }
    ).auth
    const sessionResult = maybeAuth?.getSession ? await maybeAuth.getSession() : null
    const accessToken = sessionResult?.data?.session?.access_token
    const baseHeaders = (options?.headers as Record<string, string> | undefined) ?? undefined
    const headers = baseHeaders ? { ...baseHeaders } : undefined

    if (accessToken) {
      const nextHeaders = headers ?? {}
      nextHeaders.Authorization = `Bearer ${accessToken}`
      return await supabase.functions.invoke<T>(functionName, {
        ...options,
        headers: nextHeaders,
      })
    }
    return await supabase.functions.invoke<T>(functionName, options)
  }

  function prepCourseGetName(query: Record<string, string>): string {
    const q = new URLSearchParams(query).toString()
    return q ? `prep-course?${q}` : "prep-course"
  }

  return {
    async listCourses(): Promise<PrepCourse[]> {
      const { data, error } = await invokePrepCourseFn<{ courses: PrepCourse[] }>(prepCourseGetName({}), {
        method: "GET",
      })
      if (error) await throwIfEdgeInvokeFailed(error)
      return data?.courses ?? []
    },

    async getCourse(
      courseSlug: string,
      opts?: { hydrate?: "first" | "all"; moduleId?: string },
    ): Promise<GetCourseResult> {
      const query: Record<string, string> = { courseSlug }
      if (opts?.hydrate) query.hydrate = opts.hydrate
      if (opts?.moduleId) query.moduleId = opts.moduleId
      const key = prepCourseGetName(query)
      const existing = inflightGetCourse.get(key)
      if (existing) return existing

      const request = (async () => {
        const { data, error } = await invokePrepCourseFn<{
          course: PrepCourse
          lessons: PrepLesson[]
          curriculum?: PrepCourseCurriculum
          completedLessonSlugs?: string[]
          bookmarks?: PrepCourseBookmarks
          hydratedModuleIds?: string[]
          moduleStats?: PrepCourseModuleLessonStats[]
        }>(key, { method: "GET" })
        if (error) await throwIfEdgeInvokeFailed(error)
        if (!data?.course) throw new Error("No course returned from prep-course")
        return data
      })().finally(() => {
        inflightGetCourse.delete(key)
      })

      inflightGetCourse.set(key, request)
      return request
    },

    async completeLesson(
      courseSlug: string,
      lessonSlug: string,
    ): Promise<{ completedLessonSlugs: string[] }> {
      const { data, error } = await invokePrepCourseFn<{ completedLessonSlugs: string[] }>("prep-course", {
        method: "POST",
        body: { courseSlug, lessonSlug },
      })
      if (error) await throwIfEdgeInvokeFailed(error)
      return { completedLessonSlugs: data?.completedLessonSlugs ?? [] }
    },

    async setModuleBookmark(
      courseSlug: string,
      moduleId: string,
      bookmarked: boolean,
    ): Promise<{ bookmarks: PrepCourseBookmarks }> {
      const { data, error } = await invokePrepCourseFn<{ bookmarks: PrepCourseBookmarks }>("prep-course", {
        method: "POST",
        body: { courseSlug, bookmarkModuleId: moduleId, bookmarked },
      })
      if (error) await throwIfEdgeInvokeFailed(error)
      return { bookmarks: data?.bookmarks ?? { moduleIds: [], lessonSlugs: [] } }
    },

    async setLessonBookmark(
      courseSlug: string,
      lessonSlug: string,
      bookmarked: boolean,
    ): Promise<{ bookmarks: PrepCourseBookmarks }> {
      const { data, error } = await invokePrepCourseFn<{ bookmarks: PrepCourseBookmarks }>("prep-course", {
        method: "POST",
        body: { courseSlug, bookmarkLessonSlug: lessonSlug, bookmarked },
      })
      if (error) await throwIfEdgeInvokeFailed(error)
      return { bookmarks: data?.bookmarks ?? { moduleIds: [], lessonSlugs: [] } }
    },

    async getLesson(
      courseSlug: string,
      lessonSlug: string,
    ): Promise<{
      course: PrepCourse
      lesson: PrepLesson
      linkedQuestionRefs: PrepLessonLinkedQuestionRef[]
      activeDrillAttempt: PrepLessonActiveDrillAttempt | null
      bookmarks: PrepCourseBookmarks
    }> {
      const { data, error } = await invokePrepCourseFn<{
        course: PrepCourse
        lesson: PrepLesson
        linkedQuestionRefs?: PrepLessonLinkedQuestionRef[]
        activeDrillAttempt?: PrepLessonActiveDrillAttempt | null
        bookmarks?: PrepCourseBookmarks
      }>(prepCourseGetName({ courseSlug, lessonSlug }), { method: "GET" })
      if (error) await throwIfEdgeInvokeFailed(error)
      if (!data?.course || !data.lesson) throw new Error("No lesson returned from prep-course")
      return {
        course: data.course,
        lesson: data.lesson,
        linkedQuestionRefs: data.linkedQuestionRefs ?? [],
        activeDrillAttempt: data.activeDrillAttempt ?? null,
        bookmarks: data.bookmarks ?? { moduleIds: [], lessonSlugs: [] },
      }
    },

    async adminCreateCourse(input: {
      slug: string
      title: string
      description?: string | null
      isPublished?: boolean
    }): Promise<PrepCourse> {
      const { data, error } = await invokePrepCourseFn<{ course: PrepCourse }>("prep-course-admin-create-course", {
        method: "POST",
        body: { ...input },
      })
      if (error) await throwIfEdgeInvokeFailed(error)
      if (!data?.course) throw new Error("No course returned from prep-course")
      return data.course
    },

    async adminAddLesson(input: {
      courseId: string
      slug: string
      title: string
      lessonType: "video" | "text"
      sortOrder: number
      summary?: string | null
      durationMinutes?: number | null
      videoUrl?: string | null
      textContent?: string | null
      isPublished?: boolean
    }): Promise<PrepLesson> {
      const { data, error } = await invokePrepCourseFn<{ lesson: PrepLesson }>("prep-course-admin-add-lesson", {
        method: "POST",
        body: { ...input },
      })
      if (error) await throwIfEdgeInvokeFailed(error)
      if (!data?.lesson) throw new Error("No lesson returned from prep-course")
      return data.lesson
    },
  }
}
