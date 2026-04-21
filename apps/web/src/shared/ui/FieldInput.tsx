import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/shared/utils/cn";

type FieldInputProps = InputHTMLAttributes<HTMLInputElement> & {
  leadingIcon?: ReactNode;
  trailing?: ReactNode;
  invalid?: boolean;
};

export const FieldInput = forwardRef<HTMLInputElement, FieldInputProps>(
  ({ className, leadingIcon, trailing, invalid, ...props }, ref) => {
    return (
      <div
        className={cn(
          "group relative flex h-11 items-center rounded-lg border bg-white shadow-sm transition-shadow",
          "focus-within:ring-2 focus-within:ring-brand-500/40 focus-within:border-brand-500",
          invalid
            ? "border-red-400 focus-within:ring-red-500/30 focus-within:border-red-500"
            : "border-slate-200 hover:border-slate-300",
        )}
      >
        {leadingIcon && (
          <span className="pointer-events-none flex h-full items-center pl-3 text-slate-400 group-focus-within:text-brand-500">
            {leadingIcon}
          </span>
        )}
        <input
          ref={ref}
          className={cn(
            "h-full w-full bg-transparent px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none",
            leadingIcon && "pl-2",
            trailing && "pr-10",
            className,
          )}
          {...props}
        />
        {trailing && (
          <span className="absolute inset-y-0 right-0 flex items-center pr-2">
            {trailing}
          </span>
        )}
      </div>
    );
  },
);
FieldInput.displayName = "FieldInput";
