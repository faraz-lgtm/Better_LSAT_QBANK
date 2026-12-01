import { cn } from "@/lib/utils"

const LSAC_LICENSE_HREF = "https://www.lsac.org/"
const LSAC_LICENSE_IMG = "/figma/insights-overview/lsac-licensed.png"

/** Official LSAC license strip shown on Prep drills, sections, and PrepTest list. */
function LsacLicenseBanner({ className = "" }: { className?: string }) {
  return (
    <section
      className={cn(
        "flex w-full flex-col gap-[18px] rounded-[16px] border border-[var(--greyscale-100)] bg-[var(--greyscale-0)] px-[22px] py-[18px] sm:flex-row sm:items-center",
        className,
      )}
      data-testid="lsac-license-banner"
    >
      <img
        src={LSAC_LICENSE_IMG}
        alt="Law School Admission Council"
        width={154}
        height={41}
        className="h-[41px] w-[154px] shrink-0 object-contain"
        draggable={false}
      />
      <div className="min-w-0 flex-1">
        <p className="m-0 text-sm font-bold leading-[1.35] text-[var(--color-student-heading)]">
          Official LSAC licensed prep
        </p>
        <p className="m-0 pt-0.5 text-xs leading-[1.5] tracking-[0.28px] text-[var(--greyscale-500)]">
          Practice questions and sections on betterLSAT are licensed from the Law School Admission
          Council.
        </p>
      </div>
      <a
        href={LSAC_LICENSE_HREF}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-10 shrink-0 items-center justify-center rounded-[14px] px-4 text-xs font-semibold tracking-[0.28px] text-[var(--primary)] hover:underline"
      >
        About our license
      </a>
    </section>
  )
}

export { LsacLicenseBanner, LSAC_LICENSE_HREF, LSAC_LICENSE_IMG }
