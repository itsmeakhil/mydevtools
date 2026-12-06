import * as React from "react"

import { cn } from "@/lib/utils"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex foundation-field foundation-focus h-8 w-full border border-input px-2.5 text-[length:var(--type-body)] transition-colors [transition-duration:var(--dur-hover)] motion-reduce:transition-none disabled:cursor-not-allowed py-1 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
