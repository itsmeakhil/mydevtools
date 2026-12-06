import * as React from "react"

import { cn } from "@/lib/utils"

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex foundation-field foundation-focus min-h-[60px] w-full border border-input px-2.5 text-[length:var(--type-body)] transition-colors [transition-duration:var(--dur-hover)] motion-reduce:transition-none disabled:cursor-not-allowed py-2",
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Textarea.displayName = "Textarea"

export { Textarea }
