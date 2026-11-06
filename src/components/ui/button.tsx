import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "font-display inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border-b-4 px-5 text-base font-extrabold transition active:translate-y-[3px] active:border-b-[1px] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "border-gold-600 bg-gradient-to-b from-gold-200 to-gold-400 text-onaccent hover:brightness-105",
        green: "border-pitch-800 bg-gradient-to-b from-pitch-500 to-pitch-600 text-pure hover:brightness-110",
        secondary: "border-2 border-b-4 border-white/25 bg-white/15 text-ink hover:bg-white/20",
        ghost: "border-transparent text-ink hover:bg-white/10",
        danger: "border-red-900 bg-gradient-to-b from-red-400 to-red-600 text-pure hover:brightness-110",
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
