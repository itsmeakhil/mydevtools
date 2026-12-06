import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "foundation-focus inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-control)] text-[length:var(--type-body)] font-[560] transition-colors [transition-duration:var(--dur-hover)] motion-reduce:transition-none disabled:pointer-events-none disabled:text-[hsl(var(--text-disabled))] disabled:bg-muted [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active",
        destructive:
          "bg-[hsl(var(--error-fill))] text-destructive hover:border-destructive border border-transparent active:border-destructive",
        outline:
          "border border-border bg-transparent text-foreground hover:bg-accent active:bg-[hsl(var(--state-pressed))]",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-accent active:bg-[hsl(var(--state-pressed))]",
        ghost: "text-muted-foreground hover:bg-accent hover:text-foreground active:bg-[hsl(var(--state-pressed))]",
        link: "text-primary underline-offset-4 hover:underline",
        glass: "text-muted-foreground hover:bg-accent hover:text-foreground active:bg-[hsl(var(--state-pressed))]",
      },
      size: {
        default: "h-9 px-3",
        sm: "h-8 px-3",
        lg: "h-10 px-6",
        icon: "h-8 w-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
