import { forwardRef, type InputHTMLAttributes } from "react";
import { Check } from "lucide-react";
import { cn } from "@/shared/utils/cn";

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label?: string;
};

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, label, id, ...props }, ref) => {
    return (
      <label
        htmlFor={id}
        className={cn(
          "group inline-flex cursor-pointer select-none items-center gap-2 text-sm text-slate-600",
          props.disabled && "cursor-not-allowed opacity-60",
        )}
      >
        <span className="relative inline-flex h-4 w-4 shrink-0">
          <input
            ref={ref}
            id={id}
            type="checkbox"
            className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-slate-300 bg-white shadow-sm transition-colors checked:border-brand-600 checked:bg-brand-600 hover:border-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed"
            {...props}
          />
          <Check
            className="pointer-events-none absolute left-0.5 top-0.5 h-3 w-3 text-white opacity-0 transition-opacity peer-checked:opacity-100"
            strokeWidth={3}
          />
        </span>
        {label && <span className={className}>{label}</span>}
      </label>
    );
  },
);
Checkbox.displayName = "Checkbox";
