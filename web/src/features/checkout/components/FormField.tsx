import type { ReactNode } from 'react';
import { fieldInputId, type FieldName } from '../validators/form-errors';
import { FieldError } from './FieldError';
import styles from './FormFields.module.css';

export interface FieldA11y {
  readonly id: string;
  readonly 'aria-invalid': boolean;
  readonly 'aria-describedby': string | undefined;
}

// Attributes that link an input to its label and its error text.
export function fieldA11y(name: FieldName, error: string | undefined): FieldA11y {
  const id = fieldInputId(name);
  return {
    id,
    'aria-invalid': error !== undefined,
    'aria-describedby': error === undefined ? undefined : `${id}-error`,
  };
}

export interface FormFieldProps {
  readonly name: FieldName;
  readonly label: string;
  readonly error: string | undefined;
  readonly children: ReactNode;
}

// A visible label, the control and the error text, stacked for a narrow screen.
export function FormField({ name, label, error, children }: FormFieldProps) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={fieldInputId(name)}>
        {label}
      </label>
      {children}
      <FieldError id={`${fieldInputId(name)}-error`} message={error} />
    </div>
  );
}
