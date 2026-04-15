"use client"

import * as React from "react"
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"
import { Check } from "lucide-react"

import { cn } from "@/lib/utils"

function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer size-[18px] shrink-0 cursor-pointer rounded-[5px] border-2 border-[#9ca3af] bg-gradient-to-br from-[#f9fafb] to-[#e5e7eb] shadow-[inset_0_1px_2px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.05)] transition-all duration-150",
        "hover:border-[#6b7280] hover:from-[#f3f4f6] hover:to-[#d1d5db] hover:shadow-[inset_0_1px_2px_rgba(0,0,0,0.08),0_2px_4px_rgba(0,0,0,0.08)]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "data-[state=checked]:border-[#0b6e4f] data-[state=checked]:bg-gradient-to-br data-[state=checked]:from-[#14a67a] data-[state=checked]:to-[#0b6e4f] data-[state=checked]:text-white data-[state=checked]:shadow-[0_2px_6px_rgba(11,110,79,0.35)]",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
        <Check className="size-3.5" strokeWidth={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
