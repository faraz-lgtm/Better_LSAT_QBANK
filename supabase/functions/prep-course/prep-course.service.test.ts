import { assertEquals, assertRejects } from 'jsr:@std/assert@1'
import { FREE_PREP_COURSE_SLUG } from '../_shared/prep-course-free-access.ts'
import type { PrepLessonType } from '../_shared/prep-lesson-type.ts'
import type {
  GetCourseOutlineOptions,
  PrepCourseOutline,
  PrepCourseRow,
  PrepLessonRow,
  ProfileRoleRow,
} from './prep-course.repository.ts'
import { createPrepCourseService, EntitlementError } from './prep-course.service.ts'

function mockRepo(
  overrides: Partial<{
    getProfileRole: (userId: string) => Promise<ProfileRoleRow | null>
    listPublishedCourses: () => Promise<PrepCourseRow[]>
    getPublishedCourseBySlug: (slug: string) => Promise<PrepCourseRow | null>
    getCourseOutline: (
      courseSlug: string,
      userId: string,
      opts?: GetCourseOutlineOptions,
    ) => Promise<PrepCourseOutline | null>
    listPublishedLessonsByCourse: (courseId: string) => Promise<PrepLessonRow[]>
    listPublishedCurriculum: (
      courseId: string,
      opts?: { hydrateModuleIds?: string[] | 'first' },
    ) => Promise<{
      modules: Array<{
        id: string
        course_id: string
        title: string
        sort_order: number
        duration_minutes: number | null
        sections: Array<{
          id: string
          module_id: string
          title: string
          sort_order: number
          duration_minutes: number | null
          lessons: PrepLessonRow[]
        }>
      }>
    }>
    flattenLessonsFromCurriculum: (curriculum: {
      modules: Array<{ sections: Array<{ lessons: PrepLessonRow[] }> }>
    }) => PrepLessonRow[]
    listModuleLessonStats: (courseId: string) => Promise<
      Array<{ moduleId: string; lessonCount: number; totalMinutes: number }>
    >
    getPublishedLessonBySlug: (courseId: string, lessonSlug: string) => Promise<PrepLessonRow | null>
    listCompletedLessonSlugsByCourse: (userId: string, courseId: string) => Promise<string[]>
    listCompletedLessonSlugsForLessons: (userId: string, lessons: PrepLessonRow[]) => Promise<string[]>
    listBookmarksByCourse: (userId: string, courseId: string) => Promise<{
      moduleIds: string[]
      lessonSlugs: string[]
    }>
    listBookmarksForCurriculum: (
      userId: string,
      courseId: string,
      curriculum: {
        modules: Array<{
          id: string
          sections: Array<{ lessons: PrepLessonRow[] }>
        }>
      },
    ) => Promise<{
      moduleIds: string[]
      lessonSlugs: string[]
    }>
    getPublishedModuleById: (courseId: string, moduleId: string) => Promise<{
      id: string
      course_id: string
      title: string
      sort_order: number
      duration_minutes: number | null
    } | null>
    setModuleBookmark: (userId: string, moduleId: string, bookmarked: boolean) => Promise<void>
    setLessonBookmark: (userId: string, lessonId: string, bookmarked: boolean) => Promise<void>
    upsertLessonCompletion: (userId: string, lessonId: string) => Promise<void>
    createCourse: (input: {
      slug: string
      title: string
      description: string | null
      isPublished: boolean
    }) => Promise<PrepCourseRow>
    addLesson: (input: {
      courseId: string
      slug: string
      title: string
      lessonType: PrepLessonType
      sortOrder: number
      summary: string | null
      durationMinutes: number | null
      videoUrl: string | null
      textContent: string | null
      isPublished: boolean
    }) => Promise<PrepLessonRow>
    updateCourse: (input: {
      courseId: string
      title?: string
      description?: string | null
      isPublished?: boolean
    }) => Promise<PrepCourseRow>
    updateLesson: (input: {
      lessonId: string
      title?: string
      lessonType?: PrepLessonType
      sortOrder?: number
      summary?: string | null
      durationMinutes?: number | null
      videoUrl?: string | null
      textContent?: string | null
      isPublished?: boolean
    }) => Promise<PrepLessonRow>
    getLatestStudentSnapshotByUserId: (userId: string) => Promise<{
      student_coaching_id: string | null
      linked: boolean | null
      subscription_type: string | null
      fetched_at: string
    } | null>
    listLessonLinkedQuestions: (lessonId: string) => Promise<
      Array<{
        question_id: string
        question_number: number | null
        prep_test_module_id: string | null
        prep_test_title: string | null
        section_number: number | null
        section_type: string | null
        section_title: string | null
      }>
    >
    getLatestLessonDrillAttempt: (
      userId: string,
      lessonId: string,
    ) => Promise<{
      id: string
      started_at: string
      completed_at: string | null
      raw_score: number | null
      metadata: Record<string, unknown>
    } | null>
    listAnswerEventsForSession: (
      sessionId: string,
      userId: string,
    ) => Promise<
      Array<{
        question_id: string
        selected_answer: string
        is_correct: boolean
        created_at: string
      }>
    >
  }> = {},
) {
  const course: PrepCourseRow = {
    id: 'course-1',
    slug: 'prep-course',
    title: 'Prep Course',
    description: null,
    is_published: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  const lesson: PrepLessonRow = {
    id: 'lesson-1',
    course_id: 'course-1',
    section_id: 'section-1',
    slug: 'lesson-1',
    title: 'Lesson 1',
    lesson_type: 'video_text',
    sort_order: 1,
    summary: null,
    duration_minutes: 3,
    video_url: 'https://example.com/video',
    text_content: '<p>Lesson body</p>',
    is_published: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }

  return {
    getProfileRole:
      overrides.getProfileRole ??
      (async () => ({ id: 'user-1', role: 'student', student_coaching_id: 'coach-1' })),
    getLatestStudentSnapshotByUserId:
      overrides.getLatestStudentSnapshotByUserId ??
      (async () => ({
        student_coaching_id: 'coach-1',
        linked: true,
        subscription_type: 'LawHub Advantage',
        fetched_at: '2026-01-01T00:00:00Z',
      })),
    listPublishedCourses:
      overrides.listPublishedCourses ??
      (async () => [course]),
    getPublishedCourseBySlug:
      overrides.getPublishedCourseBySlug ??
      (async () => course),
    getCourseOutline:
      overrides.getCourseOutline ??
      (async () => ({
        course,
        curriculum: {
          modules: [
            {
              id: 'mod-1',
              course_id: 'course-1',
              title: 'Module 1',
              sort_order: 1,
              duration_minutes: null,
              sections: [
                {
                  id: 'section-1',
                  module_id: 'mod-1',
                  title: 'General',
                  sort_order: 1,
                  duration_minutes: null,
                  lessons: [lesson],
                },
              ],
            },
          ],
        },
        lessons: [lesson],
        completedLessonSlugs: [],
        bookmarks: { moduleIds: [], lessonSlugs: [] },
        hydratedModuleIds: ['mod-1'],
        moduleStats: [{ moduleId: 'mod-1', lessonCount: 1, totalMinutes: 5 }],
      })),
    listPublishedCurriculum:
      overrides.listPublishedCurriculum ??
      (async () => ({
        modules: [
          {
            id: 'mod-1',
            course_id: 'course-1',
            title: 'Module 1',
            sort_order: 1,
            duration_minutes: null,
            sections: [
              {
                id: 'section-1',
                module_id: 'mod-1',
                title: 'General',
                sort_order: 1,
                duration_minutes: null,
                lessons: [lesson],
              },
            ],
          },
        ],
      })),
    listPublishedLessonsByCourse:
      overrides.listPublishedLessonsByCourse ??
      (async () => [lesson]),
    flattenLessonsFromCurriculum:
      overrides.flattenLessonsFromCurriculum ??
      ((curriculum: {
        modules: Array<{ sections: Array<{ lessons: PrepLessonRow[] }> }>
      }) =>
        curriculum.modules.flatMap((mod) =>
          mod.sections.flatMap((section) => section.lessons),
        )),
    listModuleLessonStats:
      overrides.listModuleLessonStats ??
      (async () => [{ moduleId: 'mod-1', lessonCount: 1, totalMinutes: 5 }]),
    getPublishedLessonBySlug:
      overrides.getPublishedLessonBySlug ??
      (async (_courseId, slug) => (slug === lesson.slug ? lesson : null)),
    listCompletedLessonSlugsByCourse:
      overrides.listCompletedLessonSlugsByCourse ??
      (async () => []),
    listCompletedLessonSlugsForLessons:
      overrides.listCompletedLessonSlugsForLessons ??
      (async () => []),
    listBookmarksByCourse:
      overrides.listBookmarksByCourse ??
      (async () => ({ moduleIds: [], lessonSlugs: [] })),
    listBookmarksForCurriculum:
      overrides.listBookmarksForCurriculum ??
      (async () => ({ moduleIds: [], lessonSlugs: [] })),
    getPublishedModuleById:
      overrides.getPublishedModuleById ??
      (async (_courseId, moduleId) =>
        moduleId === 'mod-1'
          ? {
              id: 'mod-1',
              course_id: 'course-1',
              title: 'Module 1',
              sort_order: 1,
              duration_minutes: null,
            }
          : null),
    setModuleBookmark:
      overrides.setModuleBookmark ??
      (async () => {}),
    setLessonBookmark:
      overrides.setLessonBookmark ??
      (async () => {}),
    upsertLessonCompletion:
      overrides.upsertLessonCompletion ??
      (async () => {}),
    createCourse:
      overrides.createCourse ??
      (async (input) => ({ ...course, ...input, is_published: input.isPublished })),
    addLesson:
      overrides.addLesson ??
      (async (input) => ({
        ...lesson,
        course_id: input.courseId,
        slug: input.slug,
        title: input.title,
        lesson_type: input.lessonType,
        sort_order: input.sortOrder,
        summary: input.summary,
        duration_minutes: input.durationMinutes,
        video_url: input.videoUrl,
        text_content: input.textContent,
        is_published: input.isPublished,
      })),
    updateCourse:
      overrides.updateCourse ??
      (async (input) => ({ ...course, id: input.courseId })),
    updateLesson:
      overrides.updateLesson ??
      (async (input) => ({ ...lesson, id: input.lessonId })),
    listLessonLinkedQuestions:
      overrides.listLessonLinkedQuestions ??
      (async () => []),
    getLatestLessonDrillAttempt:
      overrides.getLatestLessonDrillAttempt ??
      (async () => null),
    listAnswerEventsForSession:
      overrides.listAnswerEventsForSession ??
      (async () => []),
  }
}

Deno.test('prep-course service lists published courses', async () => {
  const service = createPrepCourseService({ repository: mockRepo() })
  const courses = await service.listCourses('user-1')
  assertEquals(courses.length, 1)
  assertEquals(courses[0].slug, 'prep-course')
})

Deno.test('prep-course service rejects non-admin writes', async () => {
  const service = createPrepCourseService({
    repository: mockRepo({
      getProfileRole: async () => ({ id: 'u1', role: 'student' }),
    }),
  })
  await assertRejects(
    () =>
      service.adminCreateCourse('u1', {
        slug: 'new-course',
        title: 'New Course',
      }),
    Error,
    'Admin access required',
  )
})

Deno.test('prep-course service validates lesson type payload', async () => {
  const service = createPrepCourseService({
    repository: mockRepo({
      getProfileRole: async () => ({ id: 'admin-1', role: 'admin' }),
    }),
  })
  await assertRejects(
    () =>
      service.adminAddLesson('admin-1', {
        courseId: 'course-1',
        slug: 'lesson-without-body',
        title: 'Missing body',
        lessonType: 'video_text',
        sortOrder: 1,
        textContent: null,
      }),
    Error,
    'textContent is required',
  )
})

Deno.test('prep-course service returns course and lessons by slug', async () => {
  let outlineLoads = 0
  let outlineSlug: string | null = null
  const service = createPrepCourseService({
    repository: mockRepo({
      getCourseOutline: async (courseSlug) => {
        outlineLoads += 1
        outlineSlug = courseSlug
        return {
          course: {
            id: 'course-1',
            slug: 'prep-course',
            title: 'Prep Course',
            description: null,
            is_published: true,
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
          curriculum: {
            modules: [
              {
                id: 'mod-1',
                course_id: 'course-1',
                title: 'Module 1',
                sort_order: 1,
                duration_minutes: null,
                sections: [
                  {
                    id: 'section-1',
                    module_id: 'mod-1',
                    title: 'General',
                    sort_order: 1,
                    duration_minutes: null,
                    lessons: [
                      {
                        id: 'lesson-1',
                        course_id: 'course-1',
                        section_id: 'section-1',
                        slug: 'lesson-1',
                        title: 'Lesson 1',
                        lesson_type: 'video_text',
                        sort_order: 1,
                        summary: null,
                        duration_minutes: 3,
                        video_url: 'https://example.com/video',
                        text_content: '<p>Lesson body</p>',
                        is_published: true,
                        created_at: '2026-01-01T00:00:00Z',
                        updated_at: '2026-01-01T00:00:00Z',
                      },
                    ],
                  },
                ],
              },
            ],
          },
          lessons: [
            {
              id: 'lesson-1',
              course_id: 'course-1',
              section_id: 'section-1',
              slug: 'lesson-1',
              title: 'Lesson 1',
              lesson_type: 'video_text',
              sort_order: 1,
              summary: null,
              duration_minutes: 3,
              video_url: 'https://example.com/video',
              text_content: '<p>Lesson body</p>',
              is_published: true,
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
            },
          ],
          completedLessonSlugs: [],
          bookmarks: { moduleIds: [], lessonSlugs: [] },
          hydratedModuleIds: ['mod-1'],
          moduleStats: [{ moduleId: 'mod-1', lessonCount: 1, totalMinutes: 5 }],
        }
      },
    }),
  })
  const out = await service.getCourseWithLessons('user-1', 'PREP COURSE')
  assertEquals(out.course.slug, 'prep-course')
  assertEquals(out.lessons.length, 1)
  assertEquals(out.curriculum.modules.length, 1)
  assertEquals(out.completedLessonSlugs, [])
  assertEquals(out.bookmarks, { moduleIds: [], lessonSlugs: [] })
  assertEquals(outlineLoads, 1)
  assertEquals(outlineSlug, 'prep-course')
})

Deno.test('prep-course service returns bookmarks with course', async () => {
  const service = createPrepCourseService({
    repository: mockRepo({
      getCourseOutline: async () => ({
        course: {
          id: 'course-1',
          slug: 'prep-course',
          title: 'Prep Course',
          description: null,
          is_published: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        curriculum: {
          modules: [
            {
              id: 'mod-1',
              course_id: 'course-1',
              title: 'Module 1',
              sort_order: 1,
              duration_minutes: null,
              sections: [
                {
                  id: 'section-1',
                  module_id: 'mod-1',
                  title: 'General',
                  sort_order: 1,
                  duration_minutes: null,
                  lessons: [],
                },
              ],
            },
          ],
        },
        lessons: [],
        completedLessonSlugs: [],
        bookmarks: { moduleIds: ['mod-1'], lessonSlugs: ['lesson-1'] },
        hydratedModuleIds: ['mod-1'],
        moduleStats: [{ moduleId: 'mod-1', lessonCount: 0, totalMinutes: 0 }],
      }),
    }),
  })
  const out = await service.getCourseWithLessons('user-1', 'prep-course')
  assertEquals(out.bookmarks, { moduleIds: ['mod-1'], lessonSlugs: ['lesson-1'] })
})

Deno.test('prep-course service hydrate=first loads module stats and marks first module', async () => {
  let outlineOpts: GetCourseOutlineOptions | undefined
  const firstLesson: PrepLessonRow = {
    id: 'lesson-1',
    course_id: 'course-1',
    section_id: 'section-1',
    slug: 'lesson-1',
    title: 'Lesson 1',
    lesson_type: 'video_text',
    sort_order: 1,
    summary: null,
    duration_minutes: 3,
    video_url: 'https://example.com/video',
    text_content: '<p>Lesson body</p>',
    is_published: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  const service = createPrepCourseService({
    repository: mockRepo({
      getCourseOutline: async (_slug, _userId, opts) => {
        outlineOpts = opts
        return {
          course: {
            id: 'course-1',
            slug: 'prep-course',
            title: 'Prep Course',
            description: null,
            is_published: true,
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
          curriculum: {
            modules: [
              {
                id: 'mod-1',
                course_id: 'course-1',
                title: 'Module 1',
                sort_order: 1,
                duration_minutes: null,
                sections: [
                  {
                    id: 'section-1',
                    module_id: 'mod-1',
                    title: 'General',
                    sort_order: 1,
                    duration_minutes: null,
                    lessons: [firstLesson],
                  },
                ],
              },
              {
                id: 'mod-2',
                course_id: 'course-1',
                title: 'Module 2',
                sort_order: 2,
                duration_minutes: null,
                sections: [
                  {
                    id: 'section-2',
                    module_id: 'mod-2',
                    title: 'General',
                    sort_order: 1,
                    duration_minutes: null,
                    lessons: [],
                  },
                ],
              },
            ],
          },
          lessons: [firstLesson],
          completedLessonSlugs: [],
          bookmarks: { moduleIds: [], lessonSlugs: [] },
          hydratedModuleIds: ['mod-1'],
          moduleStats: [
            { moduleId: 'mod-1', lessonCount: 1, totalMinutes: 5 },
            { moduleId: 'mod-2', lessonCount: 4, totalMinutes: 20 },
          ],
        }
      },
    }),
  })
  const out = await service.getCourseWithLessons('user-1', 'prep-course', { hydrate: 'first' })
  assertEquals(outlineOpts, { hydrate: 'first', moduleId: undefined })
  assertEquals(out.hydratedModuleIds, ['mod-1'])
  assertEquals(out.moduleStats, [
    { moduleId: 'mod-1', lessonCount: 1, totalMinutes: 5 },
    { moduleId: 'mod-2', lessonCount: 4, totalMinutes: 20 },
  ])
  assertEquals(out.lessons.length, 1)
})

Deno.test('prep-course service setModuleBookmark persists and returns bookmarks', async () => {
  let saved = false
  const service = createPrepCourseService({
    repository: mockRepo({
      setModuleBookmark: async (userId, moduleId, bookmarked) => {
        saved = true
        assertEquals(userId, 'user-1')
        assertEquals(moduleId, 'mod-1')
        assertEquals(bookmarked, true)
      },
      listBookmarksByCourse: async () => ({ moduleIds: ['mod-1'], lessonSlugs: [] }),
    }),
  })
  const out = await service.setModuleBookmark('user-1', 'prep-course', 'mod-1', true)
  assertEquals(saved, true)
  assertEquals(out.bookmarks.moduleIds, ['mod-1'])
})

Deno.test('prep-course service setLessonBookmark persists and returns bookmarks', async () => {
  let saved = false
  const service = createPrepCourseService({
    repository: mockRepo({
      setLessonBookmark: async (userId, lessonId, bookmarked) => {
        saved = true
        assertEquals(userId, 'user-1')
        assertEquals(lessonId, 'lesson-1')
        assertEquals(bookmarked, true)
      },
      listBookmarksByCourse: async () => ({ moduleIds: [], lessonSlugs: ['lesson-1'] }),
    }),
  })
  const out = await service.setLessonBookmark('user-1', 'prep-course', 'lesson-1', true)
  assertEquals(saved, true)
  assertEquals(out.bookmarks.lessonSlugs, ['lesson-1'])
})

Deno.test('prep-course service returns completed lesson slugs with course', async () => {
  const service = createPrepCourseService({
    repository: mockRepo({
      getCourseOutline: async () => ({
        course: {
          id: 'course-1',
          slug: 'prep-course',
          title: 'Prep Course',
          description: null,
          is_published: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        curriculum: { modules: [] },
        lessons: [],
        completedLessonSlugs: ['lesson-1'],
        bookmarks: { moduleIds: [], lessonSlugs: [] },
        hydratedModuleIds: [],
        moduleStats: [],
      }),
    }),
  })
  const out = await service.getCourseWithLessons('user-1', 'prep-course')
  assertEquals(out.completedLessonSlugs, ['lesson-1'])
})

Deno.test('prep-course service getCourseWithLessons throws when outline missing', async () => {
  const service = createPrepCourseService({
    repository: mockRepo({
      getCourseOutline: async () => null,
    }),
  })
  await assertRejects(
    () => service.getCourseWithLessons('user-1', 'missing'),
    Error,
    'Course not found',
  )
})

Deno.test('prep-course service getCourseWithLessons throws for unknown moduleId', async () => {
  const service = createPrepCourseService({
    repository: mockRepo({
      getCourseOutline: async () => ({
        course: {
          id: 'course-1',
          slug: 'prep-course',
          title: 'Prep Course',
          description: null,
          is_published: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        curriculum: {
          modules: [
            {
              id: 'mod-1',
              course_id: 'course-1',
              title: 'Module 1',
              sort_order: 1,
              duration_minutes: null,
              sections: [],
            },
          ],
        },
        lessons: [],
        completedLessonSlugs: [],
        bookmarks: { moduleIds: [], lessonSlugs: [] },
        hydratedModuleIds: [],
        moduleStats: [],
      }),
    }),
  })
  await assertRejects(
    () => service.getCourseWithLessons('user-1', 'prep-course', { moduleId: 'missing-mod' }),
    Error,
    'Module not found',
  )
})

Deno.test('prep-course service completeLesson upserts and returns slugs', async () => {
  let upserted = false
  const service = createPrepCourseService({
    repository: mockRepo({
      upsertLessonCompletion: async (userId, lessonId) => {
        upserted = true
        assertEquals(userId, 'user-1')
        assertEquals(lessonId, 'lesson-1')
      },
      listCompletedLessonSlugsByCourse: async () => ['lesson-1'],
    }),
  })
  const out = await service.completeLesson('user-1', 'prep-course', 'lesson-1')
  assertEquals(upserted, true)
  assertEquals(out.completedLessonSlugs, ['lesson-1'])
})

Deno.test('prep-course service completeLesson rejects missing lesson', async () => {
  const service = createPrepCourseService({
    repository: mockRepo({
      getPublishedLessonBySlug: async () => null,
    }),
  })
  await assertRejects(
    () => service.completeLesson('user-1', 'prep-course', 'missing'),
    Error,
    'Lesson not found',
  )
})

Deno.test('prep-course getLesson returns linked questions and active drill attempt', async () => {
  const activeLesson: PrepLessonRow = {
    id: 'lesson-drill',
    course_id: 'course-1',
    section_id: 'section-1',
    slug: 'active-drill-1',
    title: 'Active Drill',
    lesson_type: 'active_drill',
    sort_order: 1,
    summary: 'Practice one question.',
    duration_minutes: 0,
    video_url: null,
    text_content: '<p>Full content after drill.</p>',
    is_published: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  const service = createPrepCourseService({
    repository: mockRepo({
      getPublishedLessonBySlug: async (_courseId, slug) =>
        slug === activeLesson.slug ? activeLesson : null,
      listLessonLinkedQuestions: async () => [
        {
          question_id: 'q-99',
          question_number: 5,
          prep_test_module_id: 'LSAC133',
          prep_test_title: null,
          section_number: 2,
          section_type: 'LR',
          section_title: null,
        },
      ],
      getLatestLessonDrillAttempt: async () => ({
        id: 'sess-drill',
        started_at: '2026-01-01T00:00:00Z',
        completed_at: '2026-01-01T00:05:00Z',
        raw_score: 1,
        metadata: { questionIds: ['q-99'], lessonId: 'lesson-drill' },
      }),
      listAnswerEventsForSession: async () => [
        {
          question_id: 'q-99',
          selected_answer: 'C',
          is_correct: true,
          created_at: '2026-01-01T00:01:00Z',
        },
      ],
    }),
  })
  const out = await service.getLesson('user-1', 'prep-course', 'active-drill-1')
  assertEquals(out.lesson.lesson_type, 'active_drill')
  assertEquals(out.linkedQuestionRefs.length, 1)
  assertEquals(out.linkedQuestionRefs[0]?.question_id, 'q-99')
  assertEquals(out.activeDrillAttempt?.rawScore, 1)
  assertEquals(out.activeDrillAttempt?.questionCount, 1)
  assertEquals(out.activeDrillAttempt?.elapsedSeconds, 300)
  assertEquals(out.activeDrillAttempt?.blindReview, null)
})

Deno.test('prep-course getLesson includes drill blind review attempt metadata', async () => {
  const activeLesson = {
    id: 'lesson-drill',
    course_id: 'course-1',
    section_id: 'section-1',
    slug: 'active-drill-1',
    title: 'Active Drill',
    lesson_type: 'active_drill' as const,
    sort_order: 1,
    summary: null,
    duration_minutes: null,
    video_url: null,
    text_content: null,
    is_published: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  const service = createPrepCourseService({
    repository: mockRepo({
      getPublishedLessonBySlug: async (_courseId, slug) =>
        slug === activeLesson.slug ? activeLesson : null,
      listLessonLinkedQuestions: async () => [
        {
          question_id: 'q-99',
          question_number: 5,
          prep_test_module_id: 'LSAC133',
          prep_test_title: null,
          section_number: 2,
          section_type: 'LR',
          section_title: null,
        },
      ],
      getLatestLessonDrillAttempt: async () => ({
        id: 'sess-drill',
        started_at: '2026-01-01T00:00:00Z',
        completed_at: '2026-01-01T00:05:00Z',
        raw_score: 0,
        metadata: {
          questionIds: ['q-99'],
          lessonId: 'lesson-drill',
          drillActualAnswers: [{ questionId: 'q-99', selectedAnswer: 'A', isCorrect: false }],
          drillBlindReviewCompletedAt: '2026-01-01T00:10:00Z',
          drillBlindReviewRawScore: 1,
          drillBlindReviewAnswers: [{ questionId: 'q-99', selectedAnswer: 'C', isCorrect: true }],
        },
      }),
      listAnswerEventsForSession: async () => [
        {
          question_id: 'q-99',
          selected_answer: 'C',
          is_correct: true,
          created_at: '2026-01-01T00:08:00Z',
        },
      ],
    }),
  })
  const out = await service.getLesson('user-1', 'prep-course', 'active-drill-1')
  assertEquals(out.activeDrillAttempt?.answers[0]?.selectedAnswer, 'A')
  assertEquals(out.activeDrillAttempt?.answers[0]?.isCorrect, false)
  assertEquals(out.activeDrillAttempt?.blindReview?.rawScore, 1)
  assertEquals(out.activeDrillAttempt?.blindReview?.answers[0]?.isCorrect, true)
})

Deno.test('prep-course service allows unpaid unlinked students to list and load course outline', async () => {
  await withStripeTestEnv(async () => {
    const service = createPrepCourseService({
      repository: mockRepo({
        getProfileRole: async () => ({ id: 'user-1', role: 'student', student_coaching_id: null }),
        getLatestStudentSnapshotByUserId: async () => null,
        listPublishedCourses: async () => [
          {
            id: 'course-1',
            slug: FREE_PREP_COURSE_SLUG,
            title: 'LSAT Essentials Course',
            description: null,
            is_published: true,
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
        ],
        getCourseOutline: async (courseSlug) => ({
          course: {
            id: 'course-1',
            slug: courseSlug,
            title: 'LSAT Essentials Course',
            description: null,
            is_published: true,
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
          curriculum: { modules: [] },
          lessons: [],
          completedLessonSlugs: [],
          bookmarks: { moduleIds: [], lessonSlugs: [] },
          hydratedModuleIds: [],
          moduleStats: [],
        }),
      }),
      hasActiveSubscription: async () => false,
    })
    const courses = await service.listCourses('user-1')
    assertEquals(courses[0]?.slug, FREE_PREP_COURSE_SLUG)
    const outline = await service.getCourseWithLessons('user-1', FREE_PREP_COURSE_SLUG, {
      hydrate: 'first',
    })
    assertEquals(outline.course.slug, FREE_PREP_COURSE_SLUG)
  })
})

const STRIPE_TEST_ENV: Record<string, string> = {
  STRIPE_SECRET_KEY_TEST: 'sk_test',
  STRIPE_WEBHOOK_SECRET_TEST: 'whsec',
  STRIPE_PUBLISHABLE_KEY_TEST: 'pk_test',
  STRIPE_PRICE_ID_CORE_TEST: 'price_core_test',
  STRIPE_PRICE_ID_CORE_3_MONTH_TEST: 'price_core_3_month_test',
  STRIPE_PRICE_ID_CORE_6_MONTH_TEST: 'price_core_6_month_test',
  STRIPE_PRICE_ID_CORE_YEARLY_TEST: 'price_core_yearly_test',
  STRIPE_PRICE_ID_LIVE_MONTHLY_TEST: 'price_live_test',
  STRIPE_PRICE_ID_LSAC_YEARLY_TEST: 'price_lsac_test',
  SUPABASE_URL: 'https://abc.supabase.co',
}

async function withStripeTestEnv(run: () => Promise<void>): Promise<void> {
  const previous = { ...Deno.env.toObject() }
  for (const [key, value] of Object.entries(STRIPE_TEST_ENV)) {
    Deno.env.set(key, value)
  }
  try {
    await run()
  } finally {
    for (const key of Object.keys(STRIPE_TEST_ENV)) {
      Deno.env.delete(key)
    }
    for (const [key, value] of Object.entries(previous)) {
      if (value != null) Deno.env.set(key, value)
    }
  }
}

function freeAccessLessons() {
  const kickoffLesson: PrepLessonRow = {
    id: 'lesson-kickoff',
    course_id: 'course-1',
    section_id: 'section-kickoff',
    slug: 'welcome-to-the-arena',
    title: 'Welcome to the Arena',
    lesson_type: 'video_text',
    sort_order: 1,
    summary: null,
    duration_minutes: 1,
    video_url: null,
    text_content: '<p>Welcome</p>',
    is_published: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  const lockedLesson: PrepLessonRow = {
    ...kickoffLesson,
    id: 'lesson-anatomy',
    section_id: 'section-anatomy',
    slug: 'argument-basics',
    title: 'Argument Basics',
    sort_order: 1,
  }
  return { kickoffLesson, lockedLesson }
}

Deno.test('prep-course getLesson allows unpaid students to open The Kickoff', async () => {
  await withStripeTestEnv(async () => {
    const { kickoffLesson, lockedLesson } = freeAccessLessons()
    const service = createPrepCourseService({
      repository: mockRepo({
        getPublishedCourseBySlug: async () => ({
          id: 'course-1',
          slug: FREE_PREP_COURSE_SLUG,
          title: 'LSAT Essentials Course',
          description: null,
          is_published: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        }),
        getPublishedLessonBySlug: async (_courseId, slug) =>
          slug === kickoffLesson.slug ? kickoffLesson : slug === lockedLesson.slug ? lockedLesson : null,
        listPublishedCurriculum: async () => ({
          modules: [
            {
              id: 'kickoff',
              course_id: 'course-1',
              title: 'The Kickoff',
              sort_order: 1,
              duration_minutes: null,
              sections: [
                {
                  id: 'section-kickoff',
                  module_id: 'kickoff',
                  title: 'General',
                  sort_order: 1,
                  duration_minutes: null,
                  lessons: [kickoffLesson],
                },
              ],
            },
            {
              id: 'anatomy',
              course_id: 'course-1',
              title: 'The Anatomy of an Argument',
              sort_order: 2,
              duration_minutes: null,
              sections: [
                {
                  id: 'section-anatomy',
                  module_id: 'anatomy',
                  title: 'General',
                  sort_order: 1,
                  duration_minutes: null,
                  lessons: [lockedLesson],
                },
              ],
            },
          ],
        }),
      }),
      hasActiveSubscription: async () => false,
    })
    const out = await service.getLesson('user-1', FREE_PREP_COURSE_SLUG, 'welcome-to-the-arena')
    assertEquals(out.lesson.slug, 'welcome-to-the-arena')
  })
})

Deno.test('prep-course getLesson allows unpaid students to open Anatomy intro', async () => {
  await withStripeTestEnv(async () => {
    const { kickoffLesson, lockedLesson } = freeAccessLessons()
    const service = createPrepCourseService({
      repository: mockRepo({
        getPublishedCourseBySlug: async () => ({
          id: 'course-1',
          slug: FREE_PREP_COURSE_SLUG,
          title: 'LSAT Essentials Course',
          description: null,
          is_published: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        }),
        getPublishedLessonBySlug: async (_courseId, slug) =>
          slug === kickoffLesson.slug ? kickoffLesson : slug === lockedLesson.slug ? lockedLesson : null,
        listPublishedCurriculum: async () => ({
          modules: [
            {
              id: 'kickoff',
              course_id: 'course-1',
              title: 'The Kickoff',
              sort_order: 1,
              duration_minutes: null,
              sections: [
                {
                  id: 'section-kickoff',
                  module_id: 'kickoff',
                  title: 'General',
                  sort_order: 1,
                  duration_minutes: null,
                  lessons: [kickoffLesson],
                },
              ],
            },
            {
              id: 'anatomy',
              course_id: 'course-1',
              title: 'The Anatomy of an Argument',
              sort_order: 2,
              duration_minutes: null,
              sections: [
                {
                  id: 'section-anatomy',
                  module_id: 'anatomy',
                  title: 'Introduction',
                  sort_order: 1,
                  duration_minutes: null,
                  lessons: [lockedLesson],
                },
              ],
            },
          ],
        }),
      }),
      hasActiveSubscription: async () => false,
    })
    const out = await service.getLesson('user-1', FREE_PREP_COURSE_SLUG, 'argument-basics')
    assertEquals(out.lesson.slug, 'argument-basics')
  })
})

Deno.test('prep-course getLesson blocks unpaid students from Main Conclusion onward in Anatomy', async () => {
  await withStripeTestEnv(async () => {
    const { kickoffLesson, lockedLesson } = freeAccessLessons()
    const freeAnatomyLesson = {
      ...lockedLesson,
      id: 'lesson-anatomy-free',
      slug: 'the-basic-foundation-premises-and-conclusions',
      title: 'The Basic Foundation: Premises & Conclusions',
      sort_order: 2,
    }
    const freeSupportLesson = {
      ...lockedLesson,
      id: 'lesson-anatomy-support',
      slug: 'the-support-system',
      title: 'The "Support" System',
      sort_order: 4,
    }
    const laterLesson = {
      ...lockedLesson,
      id: 'lesson-later',
      slug: 'full-drill-main-conclusion-questions',
      title: 'Full Drill: Main Conclusion Questions',
      sort_order: 9,
    }
    const service = createPrepCourseService({
      repository: mockRepo({
        getPublishedCourseBySlug: async () => ({
          id: 'course-1',
          slug: FREE_PREP_COURSE_SLUG,
          title: 'LSAT Essentials Course',
          description: null,
          is_published: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        }),
        getPublishedLessonBySlug: async (_courseId, slug) => {
          if (slug === kickoffLesson.slug) return kickoffLesson
          if (slug === freeAnatomyLesson.slug) return freeAnatomyLesson
          if (slug === freeSupportLesson.slug) return freeSupportLesson
          if (slug === laterLesson.slug) return laterLesson
          return null
        },
        listPublishedCurriculum: async () => ({
          modules: [
            {
              id: 'kickoff',
              course_id: 'course-1',
              title: 'The Kickoff',
              sort_order: 1,
              duration_minutes: null,
              sections: [
                {
                  id: 'section-kickoff',
                  module_id: 'kickoff',
                  title: 'General',
                  sort_order: 1,
                  duration_minutes: null,
                  lessons: [kickoffLesson],
                },
              ],
            },
            {
              id: 'anatomy',
              course_id: 'course-1',
              title: 'The Anatomy of an Argument',
              sort_order: 2,
              duration_minutes: null,
              sections: [
                {
                  id: 'section-anatomy',
                  module_id: 'anatomy',
                  title: 'General',
                  sort_order: 1,
                  duration_minutes: null,
                  lessons: [freeAnatomyLesson, freeSupportLesson, laterLesson],
                },
              ],
            },
          ],
        }),
      }),
      hasActiveSubscription: async () => false,
    })
    const foundationOut = await service.getLesson(
      'user-1',
      FREE_PREP_COURSE_SLUG,
      'the-basic-foundation-premises-and-conclusions',
    )
    assertEquals(foundationOut.lesson.slug, 'the-basic-foundation-premises-and-conclusions')
    const freeOut = await service.getLesson('user-1', FREE_PREP_COURSE_SLUG, 'the-support-system')
    assertEquals(freeOut.lesson.slug, 'the-support-system')
    await assertRejects(
      () => service.getLesson('user-1', FREE_PREP_COURSE_SLUG, 'full-drill-main-conclusion-questions'),
      EntitlementError,
      'Subscribe to access this prep course content',
    )
  })
})
