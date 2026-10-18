import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-5 text-base font-bold transition active:scale-[.97] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-gradient-to-b from-gold-300 to-gold-500 text-onaccent shadow-glow hover:brightness-110",
        green: "bg-gradient-to-b from-pitch-500 to-pitch-700 text-pure hover:brightness-110",
        secondary: "border border-white/20 bg-white/10 text-ink hover:bg-white/15",
        ghost: "text-ink hover:bg-white/10",
        danger: "bg-gradient-to-b from-red-500 to-red-700 text-pure hover:brightness-110",
      },
      size: { default: "", sm: "min-h-10 px-4 text-sm", lg: "min-h-14 px-7 text-lg", icon: "size-12 px-0" },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild, ...props }, ref) => {
  const Comp = asChild ? Slot : "button";
  return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
});
Button.displayName = "Button";
export { buttonVariants };
