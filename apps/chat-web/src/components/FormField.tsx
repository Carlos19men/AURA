import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

/** Labelled text, number or date input of a form. */
export function FormField({
  label,
  children,
  ...inputProps
}: { label: string; children?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const inputId = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={inputId}>
        {label}
      </label>
      <input id={inputId} className="input" {...inputProps} />
      {children}
    </div>
  );
}

/** Labelled list of options of a form. */
export function FormSelect({
  label,
  children,
  ...selectProps
}: { label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const selectId = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={selectId}>
        {label}
      </label>
      <select id={selectId} className="input" {...selectProps}>
        {children}
      </select>
    </div>
  );
}
