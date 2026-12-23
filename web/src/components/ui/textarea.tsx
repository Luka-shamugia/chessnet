import type { TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  mono?: boolean;
}

export function Textarea({
  mono = false,
  className,
  ...props
}: TextareaProps) {
  return (
    <textarea
      className={cn(
        "w-full min-w-0 rounded-md border border-border-strong bg-surface-elevated px-2.5 py-2 text-xs leading-relaxed text-foreground placeholder:text-foreground-muted/80 transition-colors outline-hidden focus-visible:border-accent focus-visible:ring-3 focus-visible:ring-accent/25 disabled:pointer-events-none disabled:opacity-45",
        mono && "font-mono",
        className,
      )}
      {...props}
    />
  );
}
