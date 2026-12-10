import { describe, expect, it } from "vitest"

import { PREP_COURSE_ESSENTIALS_SLUG } from "@/features/prep-course/lib/prep-course-nav"
import type { PrepCourse, PrepCourseCurriculum, PrepLesson } from "@/lib/api/prep-course"

import { mapContinueLearning } from "./map-continue-learning"

function lesson(partial: Partial<PrepLesson> & Pick<PrepLesson, "id" | "slug" | "title">): PrepLesson {
  return {
    course_id: "course-1",
    lesson_type: "video",
    sort_order: 1,
    summary: null,
    duration_minutes: 10,
    video_url: null,
    text_content: null,
    is_published: true,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...partial,
  }
}

const course: PrepCourse = {
  id: "course-1",
  slug: PREP_COURSE_ESSENTIALS_SLUG,
  title: "LSAT Essential Course",
  description: null,
  is_published: true,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
}

function sampleCurriculum(): PrepCourseCurriculum {
  return {
    modules: [
      {
        id: "mod-kickoff",
        course_id: "course-1",
        title: "The Kickoff",
        sort_order: 1,
        duration_minutes: null,
        sections: [
          {
            id: "sec-1",
            module_id: "mod-kickoff",
            title: "General",
            sort_order: 1,
            duration_minutes: null,
            lessons: [
              lesson({ id: "l1", slug: "welcome", title: "Welcome to the Arena", sort_order: 1 }),
              lesson({ id: "l2", slug: "arena-2", title: "Second lesson", sort_order: 2 }),
            ],
          },
        ],
      },
      {
        id: "mod-anatomy",
        course_id: "course-1",
        title: "The Anatomy of an Argument",
        sort_order: 2,
        duration_minutes: null,
        sections: [
          {
            id: "sec-2",
            module_id: "mod-anatomy",
            title: "General",
            sort_order: 1,
            duration_minutes: null,
            lessons: [
              lesson({ id: "l3", slug: "anatomy-1", title: "Anatomy intro", sort_order: 1 }),
            ],
          },
        ],
      },
      {
        id: "mod-language",
        course_id: "course-1",
        title: "The LSAT Language",
        sort_order: 3,
        duration_minutes: null,
        sections: [
          {
            id: "sec-3",
            module_id: "mod-language",
            title: "General",
            sort_order: 1,
            duration_minutes: null,
            lessons: [
              lesson({ id: "l4", slug: "lang-1", title: "Language intro", sort_order: 1 }),
            ],
          },
        ],
      },
    ],
  }
}

describe("mapContinueLearning", () => {
  it("reports 0% and start CTA when nothing is completed", () => {
    const view = mapContinueLearning({
      course,
      curriculum: sampleCurriculum(),
      completedLessonSlugs: [],
      limitFreeAccess: true,
    })

    expect(view.courseTitle).toBe("LSAT Essentials Course")
    expect(view.progressPercent).toBe(0)
    expect(view.ctaLabel).toBe("Start course")
    expect(view.statusLabel).toMatch(/^Not started yet/)
    expect(view.focusModuleTitle).toBe("The Kickoff")
    expect(view.focusLessonTitle).toBe("Welcome to the Arena")
    expect(view.focusActionLabel).toBe("Start with:")
    expect(view.modules[0]).toMatchObject({
      title: "The Kickoff",
      kind: "progress",
      lessonsDone: 0,
      lessonsTotal: 2,
      progressPercent: 0,
    })
    expect(view.modules[2].kind).toBe("locked")
  })

  it("computes overall and module progress from completed lesson slugs", () => {
    const view = mapContinueLearning({
      course,
      curriculum: sampleCurriculum(),
      completedLessonSlugs: ["welcome"],
      limitFreeAccess: true,
    })

    // 1 of 4 lessons in curriculum (locked module still counted in totals)
    expect(view.progressPercent).toBe(25)
    expect(view.completedLessonCount).toBe(1)
    expect(view.ctaLabel).toBe("Continue course")
    expect(view.statusLabel).toMatch(/^25% complete/)
    expect(view.focusLessonTitle).toBe("Second lesson")
    expect(view.focusActionLabel).toBe("Continue with:")
    expect(view.modules[0]).toMatchObject({
      lessonsDone: 1,
      lessonsTotal: 2,
      progressPercent: 50,
    })
  })

  it("uses moduleStats totals when curriculum modules are not fully hydrated", () => {
    const curriculum: PrepCourseCurriculum = {
      modules: [
        {
          id: "mod-kickoff",
          course_id: "course-1",
          title: "The Kickoff",
          sort_order: 1,
          duration_minutes: null,
          sections: [
            {
              id: "sec-1",
              module_id: "mod-kickoff",
              title: "General",
              sort_order: 1,
              duration_minutes: null,
              lessons: [
                lesson({ id: "l1", slug: "welcome", title: "Welcome to the Arena" }),
                lesson({ id: "l2", slug: "arena-2", title: "Second lesson", sort_order: 2 }),
              ],
            },
          ],
        },
        {
          id: "mod-anatomy",
          course_id: "course-1",
          title: "The Anatomy of an Argument",
          sort_order: 2,
          duration_minutes: null,
          sections: [],
        },
      ],
    }

    const view = mapContinueLearning({
      course,
      curriculum,
      completedLessonSlugs: ["welcome"],
      moduleStats: [
        { moduleId: "mod-kickoff", lessonCount: 2, totalMinutes: 20 },
        { moduleId: "mod-anatomy", lessonCount: 25, totalMinutes: 200 },
      ],
      limitFreeAccess: true,
    })

    expect(view.lessonCount).toBe(27)
    expect(view.progressPercent).toBe(4) // 1/27
    expect(view.modules[0].progressPercent).toBe(50)
    expect(view.modules[1]).toMatchObject({
      kind: "progress",
      lessonsDone: 0,
      lessonsTotal: 25,
      progressPercent: 0,
    })
  })
})
