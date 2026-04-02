import * as React from "react"

import { cn } from "@/lib/utils"

function ShadowInput({ className, type, ...props }: React.ComponentProps<"input">) {
    return (
        <input
            type={type}
            data-slot="input"
            className={cn(
                "file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground h-9 w-full min-w-0 rounded-xl border border-white/40 bg-white/35 backdrop-blur-md px-3 py-1 text-base transition-all outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
                "shadow-[var(--shadow-button)]",
                "focus-visible:border-white/60 focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:bg-white/50 focus-visible:shadow-[var(--shadow-glass-hover)]",
                "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
                className
            )}
            {...props}
        />
    )
}

export { ShadowInput }
