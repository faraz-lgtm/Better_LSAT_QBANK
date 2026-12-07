import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts"
import { sanitizeEmailHtml, stripHtmlToText } from "./sanitize-email-html.ts"

Deno.test("sanitizeEmailHtml strips scripts and event handlers", () => {
  const raw =
    '<p onclick="alert(1)">Hi</p><script>evil()</script><a href="javascript:alert(1)">x</a><a href="https://ok.test">ok</a>'
  const out = sanitizeEmailHtml(raw)
  assertEquals(out.includes("script"), false)
  assertEquals(out.includes("onclick"), false)
  assertEquals(out.includes("javascript:"), false)
  assertEquals(out.includes('href="https://ok.test"'), true)
})

Deno.test("sanitizeEmailHtml keeps basic formatting tags", () => {
  const raw = "<p><strong>Bold</strong> and <em>italic</em></p><ul><li>One</li></ul>"
  const out = sanitizeEmailHtml(raw)
  assertEquals(out.includes("<strong>Bold</strong>"), true)
  assertEquals(out.includes("<em>italic</em>"), true)
  assertEquals(out.includes("<li>One</li>"), true)
})

Deno.test("stripHtmlToText collapses markup to readable text", () => {
  assertEquals(stripHtmlToText("<p>Hello <strong>world</strong></p>"), "Hello world")
  assertEquals(stripHtmlToText("<p></p>"), "")
})
