interface BrandMarkProps {
  className?: string;
}

/**
 * RADAR Sweep Pulse mark: one solid dot with two open concentric arcs sweeping toward the
 * upper right. Single color through currentColor, no enclosing box or shadow.
 */
export function BrandMark({ className = "size-9" }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 40 40"
      aria-hidden="true"
      focusable="false"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <circle cx="15" cy="26.5" r="4" fill="currentColor" />
      <path
        d="M 12.16 17.75 A 9.2 9.2 0 0 1 24.11 27.78"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M 10.06 11.28 A 16 16 0 0 1 30.84 28.73"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
