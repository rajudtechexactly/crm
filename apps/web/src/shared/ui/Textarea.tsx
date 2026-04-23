import { forwardRef, type TextareaHTMLAttributes } from "react";
import { cn } from "@/shared/utils/cn";

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  invalid?: boolean;
};

export const Textarea = forwardRef<HTMLTextAreaElement, Props>(
  ({ className, invalid, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "min-h-[88px] w-full rounded-lg border bg-white px-3 py-2 text-sm shadow-sm transition-shadow",
        "placeholder:text-slate-400",
        "focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500",
        "disabled:cursor-not-allowed disabled:opacity-60",
        invalid
          ? "border-red-400 focus:ring-red-500/30 focus:border-red-500"
          : "border-slate-200 hover:border-slate-300",
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = "Textarea";
