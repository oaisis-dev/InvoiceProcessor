import * as React from "react"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "file:text-foreground text-foreground placeholder:text-[var(--text-secondary)] selection:bg-primary selection:text-primary-foreground h-9 w-full min-w-0 cursor-pointer rounded-xl border border-[var(--dashboard-hairline)] bg-[var(--dashboard-panel-muted)] px-4 py-1 text-base shadow-none transition-all outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium focus:cursor-text disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        "focus-visible:border-[var(--primary)] focus-visible:ring-[var(--primary)]/20 focus-visible:ring-[3px] focus-visible:bg-white focus-visible:shadow-[var(--shadow-card)] dark:focus-visible:bg-[var(--dashboard-panel-muted)]",
        "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Input }
