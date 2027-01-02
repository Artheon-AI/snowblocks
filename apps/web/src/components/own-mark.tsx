/** The mark of Snowblocks itself, in one colour, where it did something by its own. */
export const OwnMark = ({ className }: { className?: string }) => (
  <svg aria-hidden viewBox="0 0 16 16" fill="currentColor" className={className}>
    <rect x="1" y="1" width="6.2" height="6.2" rx="1.3" />
    <rect x="8.8" y="1" width="6.2" height="6.2" rx="1.3" opacity=".55" />
    <rect x="1" y="8.8" width="6.2" height="6.2" rx="1.3" opacity=".55" />
    <rect x="8.8" y="8.8" width="6.2" height="6.2" rx="1.3" />
  </svg>
);
