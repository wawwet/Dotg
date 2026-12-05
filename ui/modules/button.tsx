import type { ComponentPropsWithRef, ReactNode } from "react";

export const buttonVariants = [
  "primary", "secondary", "outline", "ghost", "danger", "danger-soft", "glass", "link",
] as const;

export type ButtonVariant = (typeof buttonVariants)[number];
export type ButtonSize = "sm" | "md" | "lg";

export type ButtonProps = ComponentPropsWithRef<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({
  variant = "secondary", size = "md", block = false, loading = false,
  type = "button", disabled, icon, className, children, ...props
}: ButtonProps) {
  const appearance = buttonVariants.includes(variant) ? variant : "secondary";
  const density = size === "sm" || size === "lg" ? size : "md";
  return (
    <button
      {...props}
      type={type}
      className={["btn", "ui-button", className].filter(Boolean).join(" ")}
      data-variant={appearance}
      data-size={density}
      data-block={block || undefined}
      disabled={disabled || loading}
      aria-busy={loading || props["aria-busy"]}
    >
      {loading ? <span className="ui-button-spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}
