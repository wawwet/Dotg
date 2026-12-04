import type { ElementType, ReactElement, ReactNode } from "react";
export function h(type: ElementType, props?: Record<string, unknown> | null, ...children: ReactNode[]): ReactElement;
export function render(node: ReactNode, container: HTMLElement): void;
