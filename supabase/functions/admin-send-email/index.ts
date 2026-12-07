/**
 * Slim admin-send-email entry.
 * Mirrors handleAdminMicro("admin-send-email") + AdminService.sendStudentEmail
 * without bundling the full admin micro-route graph (keeps deploy payloads small).
 */
import { createClient } from "npm:@supabase/supabase-js@2"
import {
  AdminSendEmailError,
  getAdminEmailSendDefaults,
  sendAdminEmail,
} from "../_shared/admin-send-email.ts"

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
}

function json(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders,
      ...init.headers,
    },
  })
}

function readString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key]
  return typeof value === "string" ? value : undefined
}

function createServiceRoleClient() {
  const url = Deno.env.get("SUPABASE_URL")
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  if (!url || !key) throw new Error("Server misconfigured")
  return createClient(url, key)
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 })
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")
  if (!supabaseUrl || !supabaseAnonKey) {
    return json({ error: "Server misconfigured" }, { status: 500 })
  }

  const authHeader = req.headers.get("Authorization") ?? ""
  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  })
  const {
    data: { user },
    error: userErr,
  } = await userClient.auth.getUser()
  if (userErr || !user) return json({ error: "Unauthorized" }, { status: 401 })

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>

    const admin = createServiceRoleClient()
    const { data: adminProfile, error: adminErr } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle()
    if (adminErr) throw adminErr
    const role = (adminProfile?.role as string | undefined) ?? null
    if (role !== "admin" && role !== "super_admin") {
      return json({ error: "Admin access required" }, { status: 403 })
    }

    if (body.getDefaults === true) {
      const defaults = await getAdminEmailSendDefaults()
      return json({ defaults })
    }

    const studentUserId = readString(body, "studentUserId")
    const subject = readString(body, "subject")
    const htmlBody = readString(body, "htmlBody")
    const fromEmail = readString(body, "fromEmail")
    if (!studentUserId || !subject || htmlBody == null) {
      return json(
        { error: "studentUserId, subject, and htmlBody are required" },
        { status: 400 },
      )
    }

    const targetId = studentUserId.trim()
    if (!targetId) {
      return json({ error: "studentUserId is required" }, { status: 400 })
    }

    const { data: profile, error: profileErr } = await admin
      .from("profiles")
      .select("id,email,full_name,role,deleted_at")
      .eq("id", targetId)
      .maybeSingle()
    if (profileErr) throw profileErr
    if (!profile) return json({ error: "Student not found" }, { status: 404 })
    if (profile.deleted_at) {
      return json({ error: "Cannot email a deleted student" }, { status: 400 })
    }
    if (profile.role !== "student") {
      return json({ error: "Only student accounts can be emailed here" }, { status: 400 })
    }

    const toEmail = String(profile.email ?? "").trim()
    if (!toEmail) {
      return json({ error: "Student has no email on file" }, { status: 400 })
    }

    const result = await sendAdminEmail({
      toEmail,
      toName: profile.full_name as string | null,
      fromEmail,
      subject,
      htmlBody,
    })
    return json({ result })
  } catch (error) {
    if (error instanceof AdminSendEmailError) {
      return json({ error: error.message }, { status: error.status })
    }
    const message = error instanceof Error ? error.message : "Internal error"
    console.error(error)
    return json({ error: message }, { status: 500 })
  }
})
