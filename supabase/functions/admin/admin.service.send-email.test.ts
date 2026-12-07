import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts"
import { AdminSendEmailError } from "../_shared/admin-send-email.ts"
import { AuthorizationError, createAdminService } from "./admin.service.ts"

function baseRepo(overrides: Record<string, unknown> = {}) {
  return {
    getProfileRole: async () => "admin",
    getImpersonationTargetProfile: async () => ({
      id: "s1",
      email: "student@example.com",
      full_name: "Sam Student",
      role: "student",
      deleted_at: null,
    }),
    ...overrides,
  } as never
}

Deno.test("sendStudentEmail requires admin", async () => {
  const service = createAdminService({
    repository: baseRepo({ getProfileRole: async () => "student" }),
  })
  await assertRejects(
    () =>
      service.sendStudentEmail("admin1", {
        studentUserId: "s1",
        subject: "Hi",
        htmlBody: "<p>Hello</p>",
      }),
    AuthorizationError,
  )
})

Deno.test("sendStudentEmail uses profile email and calls mailer", async () => {
  let captured: {
    toEmail: string
    subject: string
    htmlBody: string
    toName?: string | null
    fromEmail?: string | null
  } | null = null
  const service = createAdminService({
    repository: baseRepo(),
    sendAdminEmail: async (input) => {
      captured = {
        toEmail: input.toEmail,
        subject: input.subject,
        htmlBody: input.htmlBody,
        toName: input.toName,
        fromEmail: input.fromEmail,
      }
      return {
        ok: true as const,
        messageId: "email_123",
        provider: "resend" as const,
        campaignId: null,
        sanitizedHtml: input.htmlBody,
        plainText: "Hello",
      }
    },
  })

  const result = await service.sendStudentEmail("admin1", {
    studentUserId: "s1",
    subject: "Check-in",
    htmlBody: "<p>Hello</p>",
    fromEmail: "coach@betterlsat.test",
  })

  assertEquals(result.provider, "resend")
  assertEquals(result.messageId, "email_123")
  assertEquals(result.campaignId, null)
  assertEquals(captured?.toEmail, "student@example.com")
  assertEquals(captured?.toName, "Sam Student")
  assertEquals(captured?.subject, "Check-in")
  assertEquals(captured?.fromEmail, "coach@betterlsat.test")
})

Deno.test("sendStudentEmail rejects missing student email", async () => {
  const service = createAdminService({
    repository: baseRepo({
      getImpersonationTargetProfile: async () => ({
        id: "s1",
        email: null,
        full_name: "Sam",
        role: "student",
        deleted_at: null,
      }),
    }),
    sendAdminEmail: async () => {
      throw new Error("should not send")
    },
  })

  await assertRejects(
    () =>
      service.sendStudentEmail("admin1", {
        studentUserId: "s1",
        subject: "Hi",
        htmlBody: "<p>Hello</p>",
      }),
    AdminSendEmailError,
  )
})
