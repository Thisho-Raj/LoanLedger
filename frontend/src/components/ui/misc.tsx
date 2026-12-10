import * as React from "react";
import * as Sw from "@radix-ui/react-switch";
import * as Tt from "@radix-ui/react-tooltip";
import * as Pop from "@radix-ui/react-popover";
import * as DM from "@radix-ui/react-dropdown-menu";
import * as Cb from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const Switch = React.forwardRef<React.ElementRef<typeof Sw.Root>, React.ComponentPropsWithoutRef<typeof Sw.Root>>(
  ({ className, ...props }, ref) => (
    <Sw.Root
      ref={ref}
      className={cn(
        "touch-target relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-rule-2 transition-colors duration-150 data-[state=checked]:bg-stamp disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <Sw.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow transition-transform duration-200 ease-[var(--ease-out)] data-[state=checked]:translate-x-[17px]" />
    </Sw.Root>
  ),
);
Switch.displayName = "Switch";

export const Checkbox = React.forwardRef<React.ElementRef<typeof Cb.Root>, React.ComponentPropsWithoutRef<typeof Cb.Root>>(
  ({ className, ...props }, ref) => (
    <Cb.Root
      ref={ref}
      className={cn(
        "touch-target flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-rule-2 bg-sheet data-[state=checked]:border-stamp data-[state=checked]:bg-stamp",
        className,
      )}
      {...props}
    >
      <Cb.Indicator>
        <Check className="size-3 text-stamp-ink" strokeWidth={3} />
      </Cb.Indicator>
    </Cb.Root>
  ),
);
Checkbox.displayName = "Checkbox";

export const TooltipProvider = Tt.Provider;
export function Tooltip({ content, children, side = "top" }: { content: React.ReactNode; children: React.ReactNode; side?: "top" | "right" | "bottom" | "left" }) {
  return (
    <Tt.Root>
      <Tt.Trigger asChild>{children}</Tt.Trigger>
      <Tt.Portal>
        <Tt.Content
          side={side}
          sideOffset={6}
          className="pop-in z-50 max-w-xs rounded-md bg-ink px-2.5 py-1.5 text-xs text-paper shadow-pop"
        >
          {content}
        </Tt.Content>
      </Tt.Portal>
    </Tt.Root>
  );
}

export const Popover = Pop.Root;
export const PopoverTrigger = Pop.Trigger;
export function PopoverContent({ className, align = "end", ...props }: React.ComponentPropsWithoutRef<typeof Pop.Content>) {
  return (
    <Pop.Portal>
      <Pop.Content
        align={align}
        sideOffset={8}
        className={cn("pop-in z-50 rounded-lg border border-rule bg-sheet shadow-pop focus-visible:outline-none", className)}
        {...props}
      />
    </Pop.Portal>
  );
}

export const DropdownMenu = DM.Root;
export const DropdownMenuTrigger = DM.Trigger;
export function DropdownMenuContent({ className, align = "end", ...props }: React.ComponentPropsWithoutRef<typeof DM.Content>) {
  return (
    <DM.Portal>
      <DM.Content
        align={align}
        sideOffset={6}
        className={cn("pop-in z-50 min-w-44 rounded-lg border border-rule bg-sheet p-1 shadow-pop", className)}
        {...props}
      />
    </DM.Portal>
  );
}
export function DropdownMenuItem({ className, destructive, ...props }: React.ComponentPropsWithoutRef<typeof DM.Item> & { destructive?: boolean }) {
  return (
    <DM.Item
      className={cn(
        "flex cursor-default select-none items-center gap-2 rounded-md px-2.5 py-2 text-sm pointer-coarse:min-h-11 outline-none data-[highlighted]:bg-sheet-2 data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-ink-3",
        destructive ? "text-overdue [&_svg]:text-overdue" : "text-ink",
        className,
      )}
      {...props}
    />
  );
}
export const DropdownMenuSeparator = () => <DM.Separator className="my-1 h-px bg-rule" />;
