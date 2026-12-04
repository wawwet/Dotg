import type { ComponentPropsWithRef, ReactNode } from "react";

type FieldFrame = {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
};

type InputProps = FieldFrame & Omit<ComponentPropsWithRef<"input">, "id" | "children"> & { as?: "input" };
type TextareaProps = FieldFrame & Omit<ComponentPropsWithRef<"textarea">, "id" | "children"> & { as: "textarea" };
export type FieldProps = InputProps | TextareaProps;

function nativeProps<T extends FieldProps>(props: T) {
  const { as, label, hint, error, ...native } = props;
  return native;
}

export function Field(props: FieldProps) {
  const { id, label, hint, error, className } = props;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const control = {
    className: ["ui-field-control", className].filter(Boolean).join(" "),
    "aria-describedby": [props["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined,
    "aria-invalid": errorId ? true : props["aria-invalid"],
  };

  return (
    <div className="ui-field">
      <label className="ui-field-label" htmlFor={id}>{label}</label>
      {props.as === "textarea"
        ? <textarea {...nativeProps(props)} {...control} />
        : <input {...nativeProps(props)} {...control} />}
      {hintId && <p className="ui-field-hint" id={hintId}>{hint}</p>}
      {errorId && <p className="ui-field-error" id={errorId} role="alert">{error}</p>}
    </div>
  );
}
