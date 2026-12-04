import type { ComponentPropsWithRef } from "react";

export type IconButtonProps = Omit<ComponentPropsWithRef<"button">, "aria-label"> & {
  label: string;
  size?: "sm" | "md";
};

export function IconButton({ label, size = "md", type = "button", className, ...props }: IconButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={["ui-icon-button", className].filter(Boolean).join(" ")}
      data-size={size}
      aria-label={label}
    />
  );
}
