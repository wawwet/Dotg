import type { ComponentPropsWithRef } from "react";

export type IconProps = Omit<ComponentPropsWithRef<"svg">, "width" | "height" | "role" | "aria-label" | "aria-hidden"> & {
  size?: number;
  label?: string;
};

export function Icon({
  size = 16, viewBox = "0 0 16 16", fill = "none",
  stroke = "currentColor", strokeWidth = 1.5, strokeLinecap = "round",
  label, ...props
}: IconProps) {
  return (
    <svg
      {...props}
      viewBox={viewBox}
      width={size}
      height={size}
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap={strokeLinecap}
      focusable="false"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
