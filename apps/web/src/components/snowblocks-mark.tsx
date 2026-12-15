export function SnowblocksMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="36" height="36" rx="10" fill="#1e3a5f" />
      <rect x="7" y="8" width="10" height="9" rx="2.2" fill="#f8fafc" />
      <rect x="19" y="8" width="10" height="9" rx="2.2" fill="#93c5fd" />
      <rect x="7" y="19" width="10" height="9" rx="2.2" fill="#93c5fd" fillOpacity="0.65" />
      <rect x="19" y="19" width="10" height="9" rx="2.2" fill="#f8fafc" />
    </svg>
  );
}
