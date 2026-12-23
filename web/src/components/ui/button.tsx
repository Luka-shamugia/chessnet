import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "default" | "compact" | "icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "border border-accent bg-accent text-accent-foreground hover:bg-accent-hover",
  secondary:
    "border border-border bg-surface-elevated text-foreground hover:border-border-strong hover:bg-surface-hover",
  ghost:
    "border border-transparent bg-transparent text-foreground-muted hover:bg-surface-hover hover:text-foreground",
  danger:
    "border border-danger/30 bg-danger-subtle text-danger hover:border-danger/55 hover:bg-danger/15",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  default: "h-9 px-3.5 text-sm leading-normal",
  compact: "h-8 px-3 text-xs leading-normal",
  icon: "h-9 w-9 p-0",
};

export function Button({
  variant = "secondary",
  size = "default",
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35 disabled:pointer-events-none disabled:opacity-45",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    />
  );
}
