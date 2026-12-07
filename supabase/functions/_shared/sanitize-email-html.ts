/**
 * Allowlisted HTML sanitizer for admin-composed emails (Deno — no DOMParser).
 * Strips scripts, event handlers, and unsafe URLs before SMTP email delivery.
 */

const ALLOWED_TAGS = new Set([
  "a",
  "b",
  "blockquote",
  "br",
  "div",
  "em",
  "h1",
  "h2",
  "h3",
  "i",
  "li",
  "ol",
  "p",
  "span",
  "strong",
  "u",
  "ul",
])

const VOID_TAGS = new Set(["br"])

function isSafeHref(href: string): boolean {
  const trimmed = href.trim()
  if (!trimmed) return false
  const lower = trimmed.toLowerCase()
  return (
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("mailto:")
  )
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

/** Strip tags and collapse whitespace for plain-text / emptiness checks. */
export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Sanitizes rich-text HTML for transactional email bodies.
 * Unknown tags are unwrapped (children kept); void/unsafe content is dropped.
 */
export function sanitizeEmailHtml(raw: string): string {
  if (!raw || typeof raw !== "string") return ""

  let html = raw
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")

  // Drop tags with event handlers or javascript: URLs early.
  html = html.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")

  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)\/?>/g
  let out = ""
  let last = 0
  let match: RegExpExecArray | null
  while ((match = tagRe.exec(html)) !== null) {
    out += html.slice(last, match.index)
    last = tagRe.lastIndex

    const full = match[0]
    const tagName = match[1].toLowerCase()
    const attrsRaw = match[2] ?? ""
    const isClosing = full.startsWith("</")
    const isSelfClosing = full.endsWith("/>") || VOID_TAGS.has(tagName)

    if (!ALLOWED_TAGS.has(tagName)) {
      // Unwrap: omit the tag itself, keep surrounding text/children.
      continue
    }

    if (isClosing) {
      if (!VOID_TAGS.has(tagName)) out += `</${tagName}>`
      continue
    }

    if (tagName === "br") {
      out += "<br>"
      continue
    }

    if (tagName === "a") {
      const hrefMatch = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrsRaw)
      const href = (hrefMatch?.[2] ?? hrefMatch?.[3] ?? hrefMatch?.[4] ?? "").trim()
      if (!isSafeHref(href)) continue
      const targetMatch = /\btarget\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrsRaw)
      const target = (targetMatch?.[2] ?? targetMatch?.[3] ?? targetMatch?.[4] ?? "").trim()
      const safeTarget = target === "_blank" ? ' target="_blank" rel="noopener noreferrer"' : ""
      out += `<a href="${escapeAttr(href)}"${safeTarget}>`
      if (isSelfClosing) out += "</a>"
      continue
    }

    out += `<${tagName}>`
    if (isSelfClosing && !VOID_TAGS.has(tagName)) out += `</${tagName}>`
  }
  out += html.slice(last)

  // Collapse empty paragraph spam from the editor.
  out = out.replace(/(<p>\s*<\/p>\s*)+/gi, "<p></p>")
  return out.trim()
}
