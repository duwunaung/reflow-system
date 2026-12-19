import { useId, type ReactNode } from 'react'

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  children?: ReactNode
  /** Optional helper line under the label (used in settings lists). */
  sub?: ReactNode
  disabled?: boolean
  className?: string
}

/**
 * 50×30 pill switch with a 44 px touch target.
 * The knob stays light in every theme (--switch-thumb); the hidden checkbox drives state.
 */
export function Switch({ checked, onChange, children, sub, disabled = false, className }: SwitchProps) {
  const id = useId()
  return (
    <label htmlFor={id} className={className ? `switch ${className}` : 'switch'}>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="track" aria-hidden="true" />
      {children != null && (
        <span className="sw-text">
          {children}
          {sub != null && <small>{sub}</small>}
        </span>
      )}
    </label>
  )
}
