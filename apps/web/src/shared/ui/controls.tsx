import { useId } from 'react'
import type { ComponentPropsWithRef, InputHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router'
import type { LinkProps } from 'react-router'

type ButtonVariant = 'primary' | 'secondary' | 'quiet'

export function Button({ variant = 'primary', type = 'button', className = '', ...props }: ComponentPropsWithRef<'button'> & { variant?: ButtonVariant }) {
  return <button type={type} className={`button button--${variant} ${className}`} {...props} />
}

export function ButtonLink({ variant = 'primary', className = '', ...props }: LinkProps & { variant?: ButtonVariant }) {
  return <Link className={`button button--${variant} ${className}`} {...props} />
}

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'children'> & { label: ReactNode; hint?: string; error?: string }

export function Field({ label, hint, error, id, className = '', 'aria-describedby': describedBy, 'aria-invalid': invalid, ...input }: FieldProps) {
  const generated = useId()
  const inputId = id ?? generated
  const hintId = `${inputId}-hint`
  const errorId = `${inputId}-error`
  const description = [describedBy, hint && hintId, error && errorId].filter(Boolean).join(' ')

  return (
    <div className={`field ${className}`}>
      <label htmlFor={inputId}>{label}{input.required && <span aria-hidden="true"> *</span>}</label>
      <input {...input} id={inputId} aria-describedby={description || undefined} aria-invalid={error ? true : invalid} />
      {hint && <p id={hintId} className="field__hint">{hint}</p>}
      {error && <p id={errorId} className="field__error">{error}</p>}
    </div>
  )
}
