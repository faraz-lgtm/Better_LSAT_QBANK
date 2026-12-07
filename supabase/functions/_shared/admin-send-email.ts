/**
 * Admin one-off email via MailerLite only (existing MAILERLITE_API_TOKEN).
 *
 * MailerLite has no transactional “send to one address” endpoint, so we:
 * 1) Create a temporary group
 * 2) Upsert the recipient into that group
 * 3) Create a regular campaign with HTML content
 * 4) Schedule it with delivery: instant
 * 5) Best-effort delete the temporary group
 *
 * No SMTP / MailerSend / Resend.
 */

import { sanitizeEmailHtml, stripHtmlToText } from "./sanitize-email-html.ts"

const MAILERLITE_API_BASE = "https://connect.mailerlite.com/api"

/** Product default when MAILERLITE_FROM_EMAIL secret is unset. Must be verified in MailerLite. */
const DEFAULT_MAILERLITE_FROM_EMAIL = "support@betterlsat.com"
const DEFAULT_MAILERLITE_FROM_NAME = "Better LSAT"

export type AdminSendEmailInput = {
  toEmail: string
  toName?: string | null
  fromEmail?: string | null
  subject: string
  htmlBody: string
  fetchImpl?: typeof fetch
  getEnv?: (key: string) => string | undefined
}

export type AdminSendEmailResult = {
  ok: true
  messageId: string | null
  provider: "mailerlite"
  campaignId: string | null
  sanitizedHtml: string
  plainText: string
}

export class AdminSendEmailError extends Error {
  readonly status: number

  constructor(message: string, status = 502) {
    super(message)
    this.name = "AdminSendEmailError"
    this.status = status
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isValidEmailAddress(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 320) return false
  return EMAIL_RE.test(trimmed)
}

export function validateAdminSendEmailPayload(input: {
  subject: string
  htmlBody: string
  toEmail: string
  fromEmail?: string | null
}): {
  subject: string
  htmlBody: string
  toEmail: string
  fromEmail: string | null
  plainText: string
} {
  const toEmail = input.toEmail.trim()
  if (!isValidEmailAddress(toEmail)) {
    throw new AdminSendEmailError("A valid recipient email is required", 400)
  }

  const fromRaw = typeof input.fromEmail === "string" ? input.fromEmail.trim() : ""
  const fromEmail = fromRaw || null
  if (fromEmail && !isValidEmailAddress(fromEmail)) {
    throw new AdminSendEmailError("A valid sender (From) email is required", 400)
  }

  const subject = input.subject.trim()
  if (!subject) throw new AdminSendEmailError("Subject is required", 400)
  if (subject.length > 200) throw new AdminSendEmailError("Subject must be 200 characters or fewer", 400)

  const sanitizedHtml = sanitizeEmailHtml(input.htmlBody)
  const plainText = stripHtmlToText(sanitizedHtml)
  if (!plainText) throw new AdminSendEmailError("Email body cannot be empty", 400)
  if (plainText.length > 50_000) {
    throw new AdminSendEmailError("Email body is too long", 400)
  }

  return { subject, htmlBody: sanitizedHtml, toEmail, fromEmail, plainText }
}

function authHeaders(apiToken: string): HeadersInit {
  return {
    Authorization: `Bearer ${apiToken}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  }
}

async function readMailerLiteError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; error?: string }
    if (typeof body?.message === "string" && body.message.trim()) return body.message.trim()
    if (typeof body?.error === "string" && body.error.trim()) return body.error.trim()
  } catch {
    // ignore
  }
  return `MailerLite returned ${response.status}`
}

function wrapCampaignHtml(html: string): string {
  // MailerLite requires a valid unsubscribe token in campaign HTML.
  if (html.includes("{$unsubscribe}")) return html
  return `${html}<p style="margin-top:24px;font-size:12px;color:#666"><a href="{$unsubscribe}">Unsubscribe</a></p>`
}

export type AdminEmailSendDefaults = {
  fromEmail: string | null
  fromName: string | null
}

/**
 * Default From for admin composer / send fallback:
 * 1) MAILERLITE_FROM_EMAIL when set
 * 2) else MailerLite account email from GET /account
 * 3) else product default support@betterlsat.com
 */
export async function getAdminEmailSendDefaults(input?: {
  fetchImpl?: typeof fetch
  getEnv?: (key: string) => string | undefined
}): Promise<AdminEmailSendDefaults> {
  const getEnv = input?.getEnv ?? ((key: string) => Deno.env.get(key) ?? undefined)
  const fetchImpl = input?.fetchImpl ?? fetch

  const fromEnv = getEnv("MAILERLITE_FROM_EMAIL")?.trim() || ""
  const nameEnv = getEnv("MAILERLITE_FROM_NAME")?.trim() || ""
  if (fromEnv && isValidEmailAddress(fromEnv)) {
    return { fromEmail: fromEnv, fromName: nameEnv || DEFAULT_MAILERLITE_FROM_NAME }
  }

  const apiToken = getEnv("MAILERLITE_API_TOKEN")?.trim()
  if (apiToken) {
    try {
      const res = await fetchImpl(`${MAILERLITE_API_BASE}/account`, {
        method: "GET",
        headers: authHeaders(apiToken),
      })
      if (res.ok) {
        const json = (await res.json()) as Record<string, unknown>
        const data =
          json.data && typeof json.data === "object"
            ? (json.data as Record<string, unknown>)
            : json
        const accountEmail = pickEmailField(data, [
          "email",
          "from",
          "from_email",
          "sender_email",
          "account_email",
        ])
        const accountName = pickStringField(data, ["name", "from_name", "sender_name", "account"])
        if (accountEmail) {
          return {
            fromEmail: accountEmail,
            fromName: nameEnv || accountName || DEFAULT_MAILERLITE_FROM_NAME,
          }
        }
      }
    } catch {
      // fall through to product default
    }
  }

  return {
    fromEmail: DEFAULT_MAILERLITE_FROM_EMAIL,
    fromName: nameEnv || DEFAULT_MAILERLITE_FROM_NAME,
  }
}

function pickStringField(data: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = data[key]
    if (typeof value === "string" && value.trim()) return value.trim()
  }
  return null
}

function pickEmailField(data: Record<string, unknown>, keys: string[]): string | null {
  const raw = pickStringField(data, keys)
  return raw && isValidEmailAddress(raw) ? raw : null
}

/** Sends an admin email through MailerLite campaigns. */
export async function sendAdminEmail(input: AdminSendEmailInput): Promise<AdminSendEmailResult> {
  const getEnv = input.getEnv ?? ((key: string) => Deno.env.get(key) ?? undefined)
  const fetchImpl = input.fetchImpl ?? fetch

  const validated = validateAdminSendEmailPayload({
    toEmail: input.toEmail,
    fromEmail: input.fromEmail,
    subject: input.subject,
    htmlBody: input.htmlBody,
  })

  const apiToken = getEnv("MAILERLITE_API_TOKEN")?.trim()
  if (!apiToken) {
    throw new AdminSendEmailError("MailerLite is not configured (set MAILERLITE_API_TOKEN)", 503)
  }

  let fromEmail = validated.fromEmail
  if (!fromEmail) {
    const defaults = await getAdminEmailSendDefaults({ fetchImpl, getEnv })
    fromEmail = defaults.fromEmail
  }
  if (!fromEmail || !isValidEmailAddress(fromEmail)) {
    throw new AdminSendEmailError(
      "No verified MailerLite From address is configured. Set the MAILERLITE_FROM_EMAIL secret to an address already verified under MailerLite → Settings → Domains, then retry.",
      400,
    )
  }

  const fromName =
    getEnv("MAILERLITE_FROM_NAME")?.trim() ||
    DEFAULT_MAILERLITE_FROM_NAME

  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const groupName = `admin-oneoff-${stamp}`.slice(0, 255)
  const campaignName = `Admin email · ${validated.toEmail} · ${stamp}`.slice(0, 255)
  const campaignHtml = wrapCampaignHtml(validated.htmlBody)

  // 1) One-recipient group (kept after send — deleting it immediately cancelled delivery)
  const groupRes = await fetchImpl(`${MAILERLITE_API_BASE}/groups`, {
    method: "POST",
    headers: authHeaders(apiToken),
    body: JSON.stringify({ name: groupName }),
  })
  if (!groupRes.ok) {
    throw new AdminSendEmailError(await readMailerLiteError(groupRes), groupRes.status >= 500 ? 502 : 400)
  }
  const groupJson = (await groupRes.json()) as { data?: { id?: string | number } }
  const tempGroupId = groupJson.data?.id != null ? String(groupJson.data.id) : null
  if (!tempGroupId) throw new AdminSendEmailError("MailerLite did not return a group id", 502)

  // 2) Upsert subscriber into that group; force active so campaigns can deliver
  const subRes = await fetchImpl(`${MAILERLITE_API_BASE}/subscribers`, {
    method: "POST",
    headers: authHeaders(apiToken),
    body: JSON.stringify({
      email: validated.toEmail,
      status: "active",
      fields: {
        email: validated.toEmail,
        ...(input.toName?.trim() ? { name: input.toName.trim() } : {}),
      },
      groups: [tempGroupId],
    }),
  })
  if (!subRes.ok) {
    throw new AdminSendEmailError(await readMailerLiteError(subRes), subRes.status >= 500 ? 502 : 400)
  }
  const subJson = (await subRes.json().catch(() => ({}))) as {
    data?: { status?: string; email?: string }
  }
  const subStatus = typeof subJson.data?.status === "string" ? subJson.data.status.toLowerCase() : ""
  if (subStatus && subStatus !== "active") {
    throw new AdminSendEmailError(
      `MailerLite subscriber status is "${subStatus}" (must be active to receive campaigns). Check the contact in MailerLite.`,
      400,
    )
  }

  // 3) Create draft campaign
  const campaignRes = await fetchImpl(`${MAILERLITE_API_BASE}/campaigns`, {
    method: "POST",
    headers: authHeaders(apiToken),
    body: JSON.stringify({
      name: campaignName,
      type: "regular",
      groups: [tempGroupId],
      emails: [
        {
          subject: validated.subject,
          from: fromEmail,
          from_name: fromName.slice(0, 255),
          content: campaignHtml,
        },
      ],
    }),
  })
  if (!campaignRes.ok) {
    throw new AdminSendEmailError(
      await readMailerLiteError(campaignRes),
      campaignRes.status >= 500 ? 502 : 400,
    )
  }
  const campaignJson = (await campaignRes.json()) as { data?: { id?: string | number } }
  const campaignId = campaignJson.data?.id != null ? String(campaignJson.data.id) : null
  if (!campaignId) throw new AdminSendEmailError("MailerLite did not return a campaign id", 502)

  // 4) Send immediately — keep the recipient group; MailerLite resolves it during delivery
  const scheduleRes = await fetchImpl(`${MAILERLITE_API_BASE}/campaigns/${campaignId}/schedule`, {
    method: "POST",
    headers: authHeaders(apiToken),
    body: JSON.stringify({ delivery: "instant" }),
  })
  if (!scheduleRes.ok) {
    throw new AdminSendEmailError(
      await readMailerLiteError(scheduleRes),
      scheduleRes.status >= 500 ? 502 : 400,
    )
  }

  return {
    ok: true,
    messageId: campaignId,
    provider: "mailerlite",
    campaignId,
    sanitizedHtml: validated.htmlBody,
    plainText: validated.plainText,
  }
}
