import fieldStyles from '../../../shared/ui/field.module.css';

export interface FieldErrorProps {
  readonly id: string;
  readonly message: string | undefined;
}

// Renders the message as text. It renders nothing while the field is valid or not yet checked.
export function FieldError({ id, message }: FieldErrorProps) {
  if (message === undefined) {
    return null;
  }
  return (
    <p id={id} className={fieldStyles.errorText}>
      {message}
    </p>
  );
}
