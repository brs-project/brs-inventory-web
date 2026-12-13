interface Props {
  className?: string
}

export function BrsMark({ className = 'h-10 w-10 text-emerald-400' }: Props) {
  return (
    <svg
      viewBox="0 0 44 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Top horizontal cap */}
      <rect x="10" y="2" width="24" height="5" rx="1.5" fill="currentColor" />
      {/* Vertical mast */}
      <rect x="20" y="7" width="4" height="18" rx="1" fill="currentColor" />
      {/* Scale beam */}
      <rect x="2" y="25" width="40" height="4" rx="2" fill="currentColor" />
      {/* Left support */}
      <rect x="4" y="29" width="3" height="11" rx="1" fill="currentColor" opacity="0.85" />
      {/* Right support */}
      <rect x="37" y="29" width="3" height="11" rx="1" fill="currentColor" opacity="0.85" />
      {/* Base bar */}
      <rect x="2" y="40" width="40" height="4" rx="1.5" fill="currentColor" opacity="0.7" />
      {/* Diamond pivot indicator */}
      <rect
        x="17"
        y="17"
        width="10"
        height="10"
        rx="1"
        fill="currentColor"
        opacity="0.45"
        transform="rotate(45 22 22)"
      />
    </svg>
  )
}
