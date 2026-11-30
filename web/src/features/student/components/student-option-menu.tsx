import { useEffect, useId, useRef, useState } from "react"
import { Check, ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

export type StudentOptionMenuOption<T extends string> = {
  value: T
  label: string
}

type StudentOptionMenuVariant = "default" | "surface"

const closedTriggerClass: Record<StudentOptionMenuVariant, string> = {
  default:
    "border-[var(--greyscale-100)] bg-[var(--greyscale-0)] text-[var(--color-student-heading)] hover:border-[color:var(--primary-100)] dark:border-[var(--greyscale-300)]",
  surface:
    "border-[var(--greyscale-100)] bg-[var(--greyscale-0)] text-[var(--color-student-heading)] hover:border-[color:var(--primary-100)] dark:border-[var(--greyscale-300)]",
}

type StudentOptionMenuProps<T extends string> = {
  value: T
  onChange: (next: T) => void
  options: readonly StudentOptionMenuOption<T>[]
  ariaLabel: string
  className?: string
  triggerClassName?: string
  menuClassName?: string
  menuAlign?: "left" | "right"
  size?: "default" | "lg"
  variant?: StudentOptionMenuVariant
}

function StudentOptionMenu<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
  triggerClassName,
  menuClassName,
  menuAlign = "left",
  size = "default",
  variant = "default",
}: StudentOptionMenuProps<T>) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const listboxId = useId()

  useEffect(() => {
    if (!open) return
    function handlePointerDown(event: PointerEvent) {
      if (!(event.target instanceof Node)) return
      if (containerRef.current?.contains(event.target)) return
      setOpen(false)
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener("pointerdown", handlePointerDown)
    document.addEventListener("keydown", handleKey)
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown)
      document.removeEventListener("keydown", handleKey)
    }
  }, [open])

  const activeLabel = options.find((option) => option.value === value)?.label ?? "Select"

  function handleSelect(next: T) {
    onChange(next)
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <div ref={containerRef} className={cn("relative w-auto min-w-0", className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        className={cn(
          "flex w-full min-w-[140px] items-center gap-2 border px-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--primary)]/30",
          size === "lg"
            ? "h-[52px] rounded-[16px] text-base font-normal tracking-[0.32px]"
            : "h-10 rounded-[10px] text-sm font-medium",
          open
            ? "border-[var(--primary)] bg-[var(--primary-25)] font-medium text-[var(--color-student-heading)]"
            : closedTriggerClass[variant],
          triggerClassName,
        )}
      >
        <span className="flex-1 truncate text-left">{activeLabel}</span>
        <ChevronDown
          className={cn(
            "shrink-0 text-[var(--greyscale-500)] transition-transform",
            size === "lg" ? "size-5" : "size-4",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>

      {open ? (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={cn(
            "absolute top-full z-[200] mt-1 flex max-h-[min(24rem,calc(100vh-8rem))] min-w-full flex-col gap-1 overflow-y-auto border border-[var(--greyscale-100)] bg-[var(--greyscale-0)] p-2 shadow-[0px_12px_24px_rgba(13,13,18,0.12)]",
            size === "lg" ? "rounded-[12px]" : "rounded-[10px]",
            menuAlign === "right" ? "right-0 left-auto" : "left-0 right-auto",
            menuClassName,
          )}
        >
          {options.map((option) => {
            const active = option.value === value
            return (
              <li key={option.value} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => handleSelect(option.value)}
                  className={cn(
                    "flex w-full min-w-0 items-start justify-between gap-3 px-3 py-2.5 font-medium tracking-[0.02em] transition-colors",
                    size === "lg"
                      ? "min-h-[44px] rounded-[8px] text-base font-normal tracking-[0.32px]"
                      : "min-h-9 rounded-[8px] text-sm",
                    active
                      ? "bg-[var(--primary-25)] text-[var(--color-student-heading)]"
                      : "text-[var(--color-student-heading)] hover:bg-[color:var(--primary-25)]/60",
                  )}
                >
                  <span className="min-w-0 flex-1 whitespace-normal text-left leading-snug">
                    {option.label}
                  </span>
                  {active ? (
                    <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
                  ) : (
                    <span className="size-4 shrink-0" aria-hidden />
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

export { StudentOptionMenu }
