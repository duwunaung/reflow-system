interface LogoMarkProps {
  size?: number
  className?: string
}

/** Turning Leaf — the Reflow mark (master artwork in design-system/logo). */
export function LogoMark({ size = 32, className }: LogoMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="15" fill="#2F5D8A" />
      <path
        d="M20 14h17a4 4 0 0 1 4 4v21l-11 11H20a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z"
        fill="#F7F8FA"
      />
      <path d="M30 50v-7a4 4 0 0 1 4-4h7l-11 11z" fill="#B5D4F2" />
    </svg>
  )
}
