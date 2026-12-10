import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const base =
  "w-full rounded-md border border-rule-2 bg-sheet px-3 text-sm text-ink placeholder:text-ink-3 transition-[border-color,box-shadow] duration-150 hover:border-ink-3/60 focus-visible:outline-none focus-visible:border-stamp focus-visible:ring-3 focus-visible:ring-stamp/20 disabled:opacity-60 disabled:cursor-not-allowed aria-[invalid=true]:border-overdue aria-[invalid=true]:ring-overdue/15 pointer-coarse:text-base";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(base, "h-9 pointer-coarse:h-11", (type === "number" || props.inputMode === "decimal") && "num", className)}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} className={cn(base, "min-h-20 py-2", className)} {...props} />,
);
Textarea.displayName = "Textarea";

/** Native select: correct on every phone, keyboard and screen reader. */
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <div className={cn("relative", className)}>
      <select ref={ref} className={cn(base, "h-9 cursor-pointer appearance-none pr-9 pointer-coarse:h-11")} {...props}>
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3"
      />
    </div>
  ),
);
Select.displayName = "Select";

/** Money input with the currency symbol as a prefix. */
export const MoneyInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { symbol?: string }>(
  ({ className, symbol = "₹", ...props }, ref) => (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-ink-3">{symbol}</span>
      <input
        ref={ref}
        inputMode="decimal"
        autoComplete="off"
        className={cn(base, "num h-9 pl-7 pointer-coarse:h-11", className)}
        {...props}
      />
    </div>
  ),
);
MoneyInput.displayName = "MoneyInput";
