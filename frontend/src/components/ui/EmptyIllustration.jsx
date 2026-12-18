// Simple line-art illustration for empty states (brand colors, no clip-art).
export function EmptyIllustration({ className }) {
  return (
    <svg
      viewBox="0 0 160 110"
      className={className}
      role="img"
      aria-label="Aucun élément à afficher"
      fill="none"
    >
      {/* calendar */}
      <rect x="34" y="26" width="66" height="58" rx="8" stroke="#0f766e" strokeWidth="2" />
      <path d="M34 42h66" stroke="#0f766e" strokeWidth="2" />
      <path d="M48 18v10M72 18v10M88 18v10" stroke="#0f766e" strokeWidth="2" strokeLinecap="round" />
      <circle cx="50" cy="58" r="3" fill="#c8a15a" />
      <circle cx="67" cy="58" r="3" fill="#0f766e" />
      <circle cx="84" cy="58" r="3" fill="#c8a15a" />
      <circle cx="50" cy="72" r="3" fill="#0f766e" opacity="0.45" />
      <circle cx="67" cy="72" r="3" fill="#c8a15a" opacity="0.45" />
      {/* leaf / heart accent */}
      <path
        d="M118 78c-9-6-14-12-14-20 0-5 4-9 8-9 3 0 5 2 6 4 1-2 3-4 6-4 4 0 8 4 8 9 0 8-5 14-14 20z"
        stroke="#0f766e"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M118 62v10M113 67h10" stroke="#c8a15a" strokeWidth="2" strokeLinecap="round" />
      {/* ground line */}
      <path d="M18 92h124" stroke="#e7e2d9" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
