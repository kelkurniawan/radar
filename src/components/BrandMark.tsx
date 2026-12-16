interface BrandMarkProps {
  className?: string;
}

/** RuteKita mark: a dotted route curving from a coral origin dot to an amber waypoint. */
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
      <rect width="40" height="40" rx="13" fill="#153F35" />
      <circle cx="20" cy="20" r="14.75" stroke="#DCEFE6" strokeOpacity="0.16" />
      <path
        d="M11 28.5C18.5 28.5 15 21.5 20.5 18.5C25 16.2 25.2 13.8 29 11.5"
        stroke="#DCEFE6"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray="0.1 5"
      />
      <circle cx="11" cy="28.5" r="3.6" fill="#F26B3A" stroke="#FFFDF9" strokeWidth="1.6" />
      <rect
        x="26.6"
        y="9.1"
        width="5"
        height="5"
        rx="1.2"
        transform="rotate(45 29.1 11.6)"
        fill="#F2B84B"
      />
    </svg>
  );
}
