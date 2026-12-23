import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  mono?: boolean;
}

export function Input({ mono = false, className, ...props }: InputProps) {
  return (
    <input
      className={cn(
        "h-8 w-full min-w-0 rounded-md border border-border-strong bg-surface-elevated px-2.5 text-xs leading-normal text-foreground placeholder:text-foreground-muted/80 transition-colors outline-hidden focus-visible:border-accent focus-visible:ring-3 focus-visible:ring-accent/25 disabled:pointer-events-none disabled:opacity-45",
        mono && "font-mono",
        className,
      )}
      {...props}
    />
  );
}
