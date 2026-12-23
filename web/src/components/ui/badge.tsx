import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant =
  | "neutral"
  | "accent"
  | "success"
  | "danger"
  | "warning";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: "border-border bg-surface-elevated text-foreground-muted",
  accent: "border-accent/30 bg-accent/12 text-accent",
  success: "border-success/25 bg-success-subtle text-success",
  danger: "border-danger/25 bg-danger-subtle text-danger",
  warning: "border-warning/25 bg-warning-subtle text-warning",
};

export function Badge({
  variant = "neutral",
  className,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-[11px] leading-normal font-medium whitespace-nowrap tabular-nums",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
}
