import { cn } from "@/lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("bg-white/30 backdrop-blur-sm animate-pulse rounded-xl", className)}
      {...props}
    />
  )
}

export { Skeleton }
