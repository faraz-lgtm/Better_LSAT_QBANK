import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import Link from "@tiptap/extension-link"
import Placeholder from "@tiptap/extension-placeholder"
import { EditorContent, useEditor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import {
  Bold,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  RemoveFormatting,
} from "lucide-react"

import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { sanitizeHtml } from "@/lib/html/sanitize-html"
import { cn } from "@/lib/utils"

export type AdminEmailRecipient = {
  id: string
  name: string
  email: string
}

export type AdminEmailComposerModalProps = {
  isOpen: boolean
  onClose: () => void
  recipient: AdminEmailRecipient | null
  /** Verified MailerLite sender shown as From (not editable). */
  defaultFromEmail?: string
  onSend: (input: {
    studentUserId: string
    subject: string
    htmlBody: string
    /** Omitted/blank → server uses verified MailerLite default. */
    fromEmail?: string
  }) => Promise<void>
  onSuccess?: () => void
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function ToolbarButton({
  active,
  disabled,
  label,
  onClick,
  children,
}: {
  active?: boolean
  disabled?: boolean
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md border text-[var(--text2)] transition-colors",
        active
          ? "border-[var(--accent)] bg-[var(--accent-bg)] text-[var(--accent)]"
          : "border-transparent hover:border-[var(--border)] hover:bg-[var(--surface2)]",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      {children}
    </button>
  )
}

function AdminEmailComposerModal({
  isOpen,
  onClose,
  recipient,
  defaultFromEmail = "",
  onSend,
  onSuccess,
}: AdminEmailComposerModalProps) {
  const [subject, setSubject] = useState("")
  const [htmlBody, setHtmlBody] = useState("")
  const [mode, setMode] = useState<"edit" | "preview">("edit")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{
    subject?: string
    body?: string
    email?: string
  }>({})
  const resolvedFromEmail = defaultFromEmail.trim()

  const recipientEmail = recipient?.email?.trim() ?? ""
  const recipientName = recipient?.name?.trim() || "Student"
  const hasValidEmail = EMAIL_RE.test(recipientEmail)

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        code: false,
        blockquote: false,
        horizontalRule: false,
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
      }),
      Placeholder.configure({ placeholder: "Write your email…" }),
    ],
    content: "",
    editable: mode === "edit" && !submitting,
    onUpdate: ({ editor: ed }) => {
      setHtmlBody(ed.getHTML())
    },
    editorProps: {
      attributes: {
        class:
          "admin-email-composer-editor min-h-[180px] max-h-[280px] overflow-y-auto px-3 py-2 text-sm leading-relaxed text-[var(--text)] focus:outline-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-[var(--accent)] [&_a]:underline [&_p]:mb-2",
      },
    },
  })

  useEffect(() => {
    if (!isOpen) return
    setSubject("")
    setHtmlBody("")
    setMode("edit")
    setSubmitting(false)
    setError(null)
    setFieldErrors({})
    editor?.commands.clearContent(true)
    editor?.commands.focus("end")
  }, [isOpen, recipient?.id, editor])

  useEffect(() => {
    editor?.setEditable(mode === "edit" && !submitting)
  }, [editor, mode, submitting])

  const plainText = useMemo(() => stripHtmlToText(htmlBody), [htmlBody])
  const wordCount = useMemo(() => {
    if (!plainText) return 0
    return plainText.split(/\s+/).filter(Boolean).length
  }, [plainText])
  const dirty = subject.trim().length > 0 || plainText.length > 0

  const requestClose = useCallback(() => {
    if (submitting) return
    if (dirty) {
      const ok = window.confirm("Discard this email draft?")
      if (!ok) return
    }
    onClose()
  }, [dirty, onClose, submitting])

  function handleOpenChange(open: boolean) {
    if (open) return
    requestClose()
  }

  function setLink() {
    if (!editor) return
    const previous = editor.getAttributes("link").href as string | undefined
    const next = window.prompt("Link URL", previous ?? "https://")
    if (next === null) return
    const trimmed = next.trim()
    if (!trimmed) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run()
      return
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: trimmed }).run()
  }

  async function handleSend() {
    if (!recipient || submitting) return
    const nextErrors: typeof fieldErrors = {}
    if (!hasValidEmail) nextErrors.email = "This student has no valid email address"
    if (!subject.trim()) nextErrors.subject = "Subject is required"
    if (!plainText) nextErrors.body = "Email body cannot be empty"
    setFieldErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    setError(null)
    try {
      await onSend({
        studentUserId: recipient.id,
        // Prefer known default; blank lets the edge function resolve MailerLite's verified sender.
        ...(resolvedFromEmail ? { fromEmail: resolvedFromEmail } : {}),
        subject: subject.trim(),
        htmlBody: editor?.getHTML() ?? htmlBody,
      })
      onSuccess?.()
      setSubject("")
      setHtmlBody("")
      editor?.commands.clearContent(true)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to send email")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <DialogRoot open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent
        className="admin-page max-w-[640px] gap-0 overflow-hidden border-[#dfe1e7] p-0 sm:max-w-[640px]"
        // React portals bubble events through the React tree (not the DOM tree). Stop
        // them here so a parent drawer backdrop cannot treat Subject focus as dismiss.
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        onPointerDownOutside={(event) => {
          if (submitting) event.preventDefault()
        }}
        onEscapeKeyDown={(event) => {
          if (submitting) {
            event.preventDefault()
            return
          }
          if (dirty) {
            event.preventDefault()
            requestClose()
          }
        }}
        onInteractOutside={(event) => {
          if (submitting) event.preventDefault()
        }}
      >
        <DialogHeader className="border-b border-[var(--border)] px-5 py-4 text-left">
          <DialogTitle className="text-[18px] font-semibold text-[#1a1b25]">Send email</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-[#666d80]">
            Sends via MailerLite using your account’s verified sender address automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-5 py-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[var(--text3)]">
              To
            </label>
            <div
              className={cn(
                "rounded-lg border bg-[var(--surface2)] px-3 py-2.5 text-sm text-[var(--text)]",
                fieldErrors.email ? "border-[var(--red)]" : "border-[var(--border)]",
              )}
            >
              <span className="font-medium">{recipientName}</span>
              <span className="text-[var(--text3)]">
                {" · "}
                {hasValidEmail ? recipientEmail : "No valid email"}
              </span>
            </div>
            {fieldErrors.email ? (
              <p className="mt-1 text-xs text-[var(--red)]">{fieldErrors.email}</p>
            ) : null}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[var(--text3)]">
              From
            </label>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2.5 text-sm text-[var(--text)]">
              {resolvedFromEmail || "support@betterlsat.com"}
            </div>
            <p className="mt-1 text-xs text-[var(--text3)]">
              Uses your verified MailerLite sender automatically.
            </p>
          </div>

          <div>
            <label
              htmlFor="admin-email-subject"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[var(--text3)]"
            >
              Subject
            </label>
            <Input
              id="admin-email-subject"
              size="sm"
              value={subject}
              disabled={submitting}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject line"
              aria-invalid={Boolean(fieldErrors.subject)}
              className={cn(fieldErrors.subject && "border-[var(--red)]")}
            />
            {fieldErrors.subject ? (
              <p className="mt-1 text-xs text-[var(--red)]">{fieldErrors.subject}</p>
            ) : null}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-[var(--text3)]">
                Body
              </label>
              <div className="flex items-center gap-1 rounded-lg border border-[var(--border)] p-0.5">
                <button
                  type="button"
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium",
                    mode === "edit" ? "bg-[var(--accent)] text-white" : "text-[var(--text2)]",
                  )}
                  onClick={() => setMode("edit")}
                  disabled={submitting}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium",
                    mode === "preview" ? "bg-[var(--accent)] text-white" : "text-[var(--text2)]",
                  )}
                  onClick={() => setMode("preview")}
                  disabled={submitting}
                >
                  Preview
                </button>
              </div>
            </div>

            {mode === "edit" ? (
              <div
                className={cn(
                  "overflow-hidden rounded-lg border bg-white",
                  fieldErrors.body ? "border-[var(--red)]" : "border-[var(--border)]",
                )}
              >
                <div className="flex flex-wrap gap-1 border-b border-[var(--border)] bg-[var(--surface2)] px-2 py-1.5">
                  <ToolbarButton
                    label="Bold"
                    active={editor?.isActive("bold")}
                    disabled={!editor || submitting}
                    onClick={() => editor?.chain().focus().toggleBold().run()}
                  >
                    <Bold className="size-3.5" />
                  </ToolbarButton>
                  <ToolbarButton
                    label="Italic"
                    active={editor?.isActive("italic")}
                    disabled={!editor || submitting}
                    onClick={() => editor?.chain().focus().toggleItalic().run()}
                  >
                    <Italic className="size-3.5" />
                  </ToolbarButton>
                  <ToolbarButton
                    label="Bullet list"
                    active={editor?.isActive("bulletList")}
                    disabled={!editor || submitting}
                    onClick={() => editor?.chain().focus().toggleBulletList().run()}
                  >
                    <List className="size-3.5" />
                  </ToolbarButton>
                  <ToolbarButton
                    label="Numbered list"
                    active={editor?.isActive("orderedList")}
                    disabled={!editor || submitting}
                    onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                  >
                    <ListOrdered className="size-3.5" />
                  </ToolbarButton>
                  <ToolbarButton
                    label="Insert link"
                    active={editor?.isActive("link")}
                    disabled={!editor || submitting}
                    onClick={setLink}
                  >
                    <Link2 className="size-3.5" />
                  </ToolbarButton>
                  <ToolbarButton
                    label="Clear formatting"
                    disabled={!editor || submitting}
                    onClick={() => editor?.chain().focus().unsetAllMarks().clearNodes().run()}
                  >
                    <RemoveFormatting className="size-3.5" />
                  </ToolbarButton>
                </div>
                <EditorContent editor={editor} />
              </div>
            ) : (
              <div
                className="admin-email-preview min-h-[180px] max-h-[280px] overflow-y-auto rounded-lg border border-[var(--border)] bg-white px-4 py-3 text-sm leading-relaxed text-[var(--text)] [&_a]:text-[var(--accent)] [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5"
                dangerouslySetInnerHTML={{
                  __html: plainText
                    ? sanitizeHtml(htmlBody)
                    : "<p class='text-[var(--text3)]'>Nothing to preview yet.</p>",
                }}
              />
            )}

            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[var(--text3)]">
              <span>
                {plainText.length} characters · {wordCount} words
              </span>
              {fieldErrors.body ? <span className="text-[var(--red)]">{fieldErrors.body}</span> : null}
            </div>
          </div>

          {error ? (
            <p role="alert" className="rounded-lg border border-[var(--red)]/30 bg-[#fff5f5] px-3 py-2 text-sm text-[var(--red)]">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="border-t border-[var(--border)] px-5 py-4 sm:justify-between">
          <button
            type="button"
            className="admin-btn admin-btn-ghost !px-3 !py-1.5 !text-sm"
            disabled={submitting}
            onClick={requestClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-primary inline-flex items-center gap-2 !px-4 !py-1.5 !text-sm"
            disabled={submitting || !hasValidEmail}
            onClick={() => void handleSend()}
          >
            {submitting ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Sending…
              </>
            ) : (
              "Send email"
            )}
          </button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  )
}

export { AdminEmailComposerModal }
