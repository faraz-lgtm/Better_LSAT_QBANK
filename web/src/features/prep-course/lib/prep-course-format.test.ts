import { describe, expect, it } from "vitest"

import {
  countCompletedLessons,
  curriculumStats,
  findLessonLocation,
  flattenCurriculumLessons,
  isResolvedAdaptiveDrillLesson,
  lessonProgressPercent,
  lessonRowSubtitle,
  nextCurriculumLessonSlug,
  nextLessonSlug,
  prepCourseDisplayTitle,
  prevCurriculumLessonSlug,
  resolveLessonRowDisplay,
  normalizeCurriculum,
  shouldFlattenModuleSections,
} from "./prep-course-format"
import type { PrepCourseCurriculum } from "@/lib/api/prep-course"
import type { PrepLesson } from "@/lib/api/prep-course"

const baseLesson: PrepLesson = {
  id: "l1",
  course_id: "c1",
  slug: "intro",
  title: "Intro",
  lesson_type: "video",
  sort_order: 1,
  summary: null,
  duration_minutes: 10,
  video_url: null,
  text_content: null,
  is_published: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
}

describe("prep-course-format curriculum helpers", () => {
  it("normalizeCurriculum builds fallback module when empty", () => {
    const out = normalizeCurriculum(undefined, [baseLesson], "c1")
    expect(out.modules).toHaveLength(1)
    expect(out.modules[0]?.sections[0]?.lessons[0]?.slug).toBe("intro")
  })

  it("curriculumStats aggregates counts", () => {
    const stats = curriculumStats(
      normalizeCurriculum(undefined, [baseLesson, { ...baseLesson, id: "l2", slug: "two", sort_order: 2 }], "c1"),
    )
    expect(stats.moduleCount).toBe(1)
    expect(stats.lessonCount).toBe(2)
    expect(stats.totalMinutes).toBe(20)
  })

  it("findLessonLocation returns module and section ids", () => {
    const curriculum = normalizeCurriculum(undefined, [baseLesson], "c1")
    const loc = findLessonLocation(curriculum, "intro")
    expect(loc?.moduleId).toBe("fallback-module")
    expect(loc?.sectionId).toBe("fallback-section")
  })

  it("shouldFlattenModuleSections hides default General wrapper", () => {
    const curriculum = normalizeCurriculum(undefined, [baseLesson], "c1")
    expect(shouldFlattenModuleSections(curriculum.modules[0]!)).toBe(true)
    expect(
      shouldFlattenModuleSections({
        id: "m1",
        course_id: "c1",
        title: "Prep Course",
        sort_order: 1,
        duration_minutes: null,
        sections: [
          {
            id: "s1",
            module_id: "m1",
            title: "Introduction",
            sort_order: 1,
            duration_minutes: null,
            lessons: [baseLesson],
          },
          {
            id: "s2",
            module_id: "m1",
            title: "Advanced",
            sort_order: 2,
            duration_minutes: null,
            lessons: [],
          },
        ],
      }),
    ).toBe(false)
  })

  it("lessonRowSubtitle formats drill labels with duration", () => {
    expect(
      lessonRowSubtitle({
        ...baseLesson,
        lesson_type: "adaptive_drill",
        duration_minutes: 30,
      }),
    ).toEqual({
      label: "Smart Drill",
      duration: "30 mins",
      accentClass: "text-[#0bbcc9]",
    })
    expect(
      lessonRowSubtitle({
        ...baseLesson,
        lesson_type: "active_drill",
        duration_minutes: 11,
      }),
    ).toEqual({
      label: "Active Drill",
      duration: "11 mins",
      accentClass: "text-[#00bc54]",
    })
    expect(
      lessonRowSubtitle({
        ...baseLesson,
        lesson_type: "rep_work",
        duration_minutes: 21,
      }),
    ).toEqual({
      label: "Rep Work",
      duration: "21 mins",
      accentClass: "text-[#3374ff]",
    })
    expect(lessonRowSubtitle(baseLesson)).toBeNull()
  })

  it("resolveLessonRowDisplay uses the uploaded lesson type, not title or body guesses", () => {
    expect(
      resolveLessonRowDisplay({
        ...baseLesson,
        lesson_type: "video_text",
        title: "Active Drill: Identifying Premises and Conclusions (Easy)",
        text_content: "<p>You try this example after reading.</p>",
        duration_minutes: 0,
      }),
    ).toEqual({
      title: "Active Drill: Identifying Premises and Conclusions (Easy)",
      iconType: "video_text",
      subtitle: null,
    })
    expect(
      resolveLessonRowDisplay({
        ...baseLesson,
        lesson_type: "video_text",
        title: "Rep Work: Following the Signs",
        duration_minutes: 0,
      }).subtitle,
    ).toBeNull()
    expect(
      resolveLessonRowDisplay({
        ...baseLesson,
        lesson_type: "video_text",
        title: "Full Drill: Main Conclusion Questions",
        duration_minutes: 0,
      }).subtitle,
    ).toBeNull()
    expect(
      isResolvedAdaptiveDrillLesson({
        ...baseLesson,
        lesson_type: "video_text",
        slug: "full-drill-main-conclusion-questions",
        title: "Main Conclusion Questions",
      }),
    ).toBe(false)
    expect(
      resolveLessonRowDisplay({
        ...baseLesson,
        lesson_type: "active_drill",
        title: "Active Drill: Identifying Premises and Conclusions (Easy)",
        duration_minutes: 11,
      }),
    ).toEqual({
      title: "Identifying Premises and Conclusions (Easy)",
      iconType: "active_drill",
      subtitle: {
        label: "Active Drill",
        duration: "11 mins",
        accentClass: "text-[#00bc54]",
      },
    })
  })

  it("countCompletedLessons and lessonProgressPercent", () => {
    const lessons = [baseLesson, { ...baseLesson, id: "l2", slug: "two" }]
    expect(countCompletedLessons(lessons, ["intro"])).toBe(1)
    expect(lessonProgressPercent(1, 2)).toBe(50)
    expect(lessonProgressPercent(0, 0)).toBe(0)
  })
})

describe("prepCourseDisplayTitle", () => {
  it("renames Essentials course by slug or legacy title", () => {
    expect(
      prepCourseDisplayTitle({
        slug: "betterlsat-core-syllabus-structure-content",
        title: "BetterLSAT Core Syllabus Structure + Content",
      }),
    ).toBe("LSAT Essentials Course")
    expect(
      prepCourseDisplayTitle({
        slug: "other-course",
        title: "BetterLSAT Core Syllabus Structure + Content",
      }),
    ).toBe("LSAT Essentials Course")
    expect(prepCourseDisplayTitle({ slug: "other", title: "LSAT Essential Course" })).toBe(
      "LSAT Essentials Course",
    )
    expect(prepCourseDisplayTitle({ slug: "rc-mastery", title: "RC Mastery" })).toBe("RC Mastery Course")
    expect(prepCourseDisplayTitle({ slug: "other", title: "RC Mastery" })).toBe("RC Mastery Course")
    expect(prepCourseDisplayTitle({ slug: "other", title: "Other Course" })).toBe("Other Course")
  })

  it("nextLessonSlug returns the following lesson and null when current is missing", () => {
    const lessons = [
      baseLesson,
      { ...baseLesson, id: "l2", slug: "two", sort_order: 2 },
      { ...baseLesson, id: "l3", slug: "three", sort_order: 3 },
    ]
    expect(nextLessonSlug(lessons, "intro")).toBe("two")
    expect(nextLessonSlug(lessons, "three")).toBeNull()
    expect(nextLessonSlug(lessons, "missing")).toBeNull()
  })

  it("nextCurriculumLessonSlug follows module → section → lesson order, not interleaved sort_order", () => {
    const curriculum: PrepCourseCurriculum = {
      modules: [
        {
          id: "kickoff",
          course_id: "c1",
          title: "The Kickoff",
          sort_order: 1,
          duration_minutes: null,
          sections: [
            {
              id: "s1",
              module_id: "kickoff",
              title: "General",
              sort_order: 1,
              duration_minutes: null,
              lessons: [
                { ...baseLesson, id: "k1", slug: "welcome-to-the-arena", sort_order: 1 },
                { ...baseLesson, id: "k2", slug: "the-marathon-and-the-shortcut", sort_order: 2 },
              ],
            },
          ],
        },
        {
          id: "grammar",
          course_id: "c1",
          title: "Practical Grammar",
          sort_order: 3,
          duration_minutes: null,
          sections: [
            {
              id: "s3",
              module_id: "grammar",
              title: "General",
              sort_order: 1,
              duration_minutes: null,
              lessons: [{ ...baseLesson, id: "g1", slug: "claims-subjects-predicates", sort_order: 1 }],
            },
          ],
        },
      ],
    }

    // Flat list ordered only by lesson.sort_order would wrongly put grammar L1 after kickoff L1.
    const interleavedBySortOrder = [
      curriculum.modules[0]!.sections[0]!.lessons[0]!,
      curriculum.modules[1]!.sections[0]!.lessons[0]!,
      curriculum.modules[0]!.sections[0]!.lessons[1]!,
    ]
    expect(nextLessonSlug(interleavedBySortOrder, "welcome-to-the-arena")).toBe("claims-subjects-predicates")

    expect(flattenCurriculumLessons(curriculum).map((l) => l.slug)).toEqual([
      "welcome-to-the-arena",
      "the-marathon-and-the-shortcut",
      "claims-subjects-predicates",
    ])
    expect(nextCurriculumLessonSlug(curriculum, "welcome-to-the-arena")).toBe(
      "the-marathon-and-the-shortcut",
    )
    expect(prevCurriculumLessonSlug(curriculum, "claims-subjects-predicates")).toBe(
      "the-marathon-and-the-shortcut",
    )
    expect(nextCurriculumLessonSlug(curriculum, "claims-subjects-predicates")).toBeNull()
  })
})
