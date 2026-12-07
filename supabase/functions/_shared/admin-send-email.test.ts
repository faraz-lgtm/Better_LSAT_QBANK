import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts"
import {
  AdminSendEmailError,
  getAdminEmailSendDefaults,
  sendAdminEmail,
  validateAdminSendEmailPayload,
} from "./admin-send-email.ts"

Deno.test("validateAdminSendEmailPayload rejects missing subject and empty body", () => {
  try {
    validateAdminSendEmailPayload({ toEmail: "a@b.com", subject: "  ", htmlBody: "<p>Hi</p>" })
    throw new Error("expected throw")
  } catch (e) {
    assertEquals(e instanceof AdminSendEmailError, true)
    assertEquals((e as AdminSendEmailError).status, 400)
  }

  try {
    validateAdminSendEmailPayload({ toEmail: "a@b.com", subject: "Hi", htmlBody: "<p></p>" })
    throw new Error("expected throw")
  } catch (e) {
    assertEquals(e instanceof AdminSendEmailError, true)
  }
})

Deno.test("validateAdminSendEmailPayload sanitizes HTML", () => {
  const result = validateAdminSendEmailPayload({
    toEmail: "student@example.com",
    subject: "Welcome",
    htmlBody: "<p>Hello<script>x()</script></p>",
    fromEmail: "coach@example.com",
  })
  assertEquals(result.htmlBody.includes("script"), false)
  assertEquals(result.plainText, "Hello")
  assertEquals(result.fromEmail, "coach@example.com")
})

Deno.test("sendAdminEmail requires MailerLite token", async () => {
  await assertRejects(
    () =>
      sendAdminEmail({
        toEmail: "a@b.com",
        subject: "Hi",
        htmlBody: "<p>Hello</p>",
        fromEmail: "from@example.com",
        getEnv: () => undefined,
      }),
    AdminSendEmailError,
  )
})

Deno.test("sendAdminEmail creates group, upserts subscriber, campaigns, schedules", async () => {
  const calls: Array<{ url: string; method: string; body?: unknown }> = []
  const result = await sendAdminEmail({
    toEmail: "student@example.com",
    toName: "Sam Student",
    fromEmail: "hello@verified.test",
    subject: "Check-in",
    htmlBody: "<p>How is prep going?</p>",
    getEnv: (key) => {
      if (key === "MAILERLITE_API_TOKEN") return "ml-token"
      if (key === "MAILERLITE_FROM_NAME") return "Better LSAT"
      return undefined
    },
    fetchImpl: async (url, init) => {
      const method = String(init?.method ?? "GET").toUpperCase()
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url: String(url), method, body })

      if (method === "POST" && String(url).endsWith("/groups")) {
        return new Response(JSON.stringify({ data: { id: "grp-1" } }), { status: 201 })
      }
      if (method === "POST" && String(url).endsWith("/subscribers")) {
        return new Response(JSON.stringify({ data: { id: "sub-1", status: "active" } }), {
          status: 200,
        })
      }
      if (method === "POST" && String(url).endsWith("/campaigns")) {
        return new Response(JSON.stringify({ data: { id: "camp-1" } }), { status: 201 })
      }
      if (method === "POST" && String(url).includes("/campaigns/camp-1/schedule")) {
        return new Response(JSON.stringify({ data: { id: "camp-1" } }), { status: 200 })
      }
      return new Response(JSON.stringify({ message: `unexpected ${method} ${url}` }), { status: 500 })
    },
  })

  assertEquals(result.ok, true)
  assertEquals(result.provider, "mailerlite")
  assertEquals(result.campaignId, "camp-1")
  assertEquals(result.messageId, "camp-1")

  const subscriberCall = calls.find((c) => c.method === "POST" && c.url.endsWith("/subscribers"))
  assertEquals((subscriberCall?.body as { status: string }).status, "active")

  const campaignCall = calls.find((c) => c.method === "POST" && c.url.endsWith("/campaigns"))
  const campaignBody = campaignCall?.body as {
    groups: string[]
    emails: Array<{ from: string; subject: string; content: string; from_name: string }>
  }
  assertEquals(campaignBody.groups, ["grp-1"])
  assertEquals(campaignBody.emails[0]?.from, "hello@verified.test")
  assertEquals(campaignBody.emails[0]?.subject, "Check-in")
  assertEquals(campaignBody.emails[0]?.from_name, "Better LSAT")
  assertEquals(campaignBody.emails[0]?.content.includes("How is prep going?"), true)
  assertEquals(campaignBody.emails[0]?.content.includes("{$unsubscribe}"), true)

  const scheduleCall = calls.find((c) => c.url.includes("/schedule"))
  assertEquals((scheduleCall?.body as { delivery: string }).delivery, "instant")
  assertEquals(
    calls.some((c) => c.method === "DELETE"),
    false,
    "must not delete the recipient group before MailerLite delivers",
  )
})

Deno.test("getAdminEmailSendDefaults prefers MAILERLITE_FROM_EMAIL", async () => {
  const defaults = await getAdminEmailSendDefaults({
    getEnv: (key) => {
      if (key === "MAILERLITE_FROM_EMAIL") return "hello@verified.test"
      if (key === "MAILERLITE_FROM_NAME") return "Better LSAT"
      if (key === "MAILERLITE_API_TOKEN") return "ml-token"
      return undefined
    },
    fetchImpl: async () => {
      throw new Error("should not call MailerLite when FROM_EMAIL is set")
    },
  })
  assertEquals(defaults, { fromEmail: "hello@verified.test", fromName: "Better LSAT" })
})

Deno.test("getAdminEmailSendDefaults uses support@betterlsat.com product default", async () => {
  const defaults = await getAdminEmailSendDefaults({
    getEnv: () => undefined,
    fetchImpl: async () => {
      throw new Error("should not call MailerLite without token")
    },
  })
  assertEquals(defaults, {
    fromEmail: "support@betterlsat.com",
    fromName: "Better LSAT",
  })
})

Deno.test("getAdminEmailSendDefaults falls back to MailerLite account email", async () => {
  const defaults = await getAdminEmailSendDefaults({
    getEnv: (key) => (key === "MAILERLITE_API_TOKEN" ? "ml-token" : undefined),
    fetchImpl: async (url) => {
      assertEquals(String(url).endsWith("/account"), true)
      return new Response(
        JSON.stringify({ data: { email: "account@mailerlite.test", name: "Scale Brands" } }),
        { status: 200 },
      )
    },
  })
  assertEquals(defaults, {
    fromEmail: "account@mailerlite.test",
    fromName: "Scale Brands",
  })
})

Deno.test("sendAdminEmail uses product default when fromEmail omitted and account missing", async () => {
  const calls: Array<{ url: string; method: string; body?: unknown }> = []
  await sendAdminEmail({
    toEmail: "student@example.com",
    subject: "Hi",
    htmlBody: "<p>Hello</p>",
    getEnv: (key) => (key === "MAILERLITE_API_TOKEN" ? "ml-token" : undefined),
    fetchImpl: async (url, init) => {
      const method = String(init?.method ?? "GET").toUpperCase()
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url: String(url), method, body })
      if (method === "GET" && String(url).endsWith("/account")) {
        return new Response(JSON.stringify({ data: {} }), { status: 200 })
      }
      if (method === "POST" && String(url).endsWith("/groups")) {
        return new Response(JSON.stringify({ data: { id: "grp-1" } }), { status: 201 })
      }
      if (method === "POST" && String(url).endsWith("/subscribers")) {
        return new Response(JSON.stringify({ data: { id: "sub-1", status: "active" } }), {
          status: 200,
        })
      }
      if (method === "POST" && String(url).endsWith("/campaigns")) {
        return new Response(JSON.stringify({ data: { id: "camp-1" } }), { status: 201 })
      }
      if (method === "POST" && String(url).includes("/schedule")) {
        return new Response(JSON.stringify({ data: { id: "camp-1" } }), { status: 200 })
      }
      return new Response("unexpected", { status: 500 })
    },
  })

  const campaignCall = calls.find((c) => c.method === "POST" && c.url.endsWith("/campaigns"))
  const campaignBody = campaignCall?.body as {
    emails: Array<{ from: string; from_name: string }>
  }
  assertEquals(campaignBody.emails[0]?.from, "support@betterlsat.com")
  assertEquals(campaignBody.emails[0]?.from_name, "Better LSAT")
})
