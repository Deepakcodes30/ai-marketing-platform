// The product's mark: an "A" drawn as two strokes and a crossbar, with one warm spark, on the brand violet. Drawn here (not an image file) so it is sharp at any
// size and takes its colors from the theme in tailwind.config.js like everything else.
export default function BrandMark({ size = 32, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect width="32" height="32" rx="9" className="fill-primary-500" />
      <path d="M9 23.5 16 8l7 15.5M12.2 18.5h7.6" className="stroke-white" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="24.2" cy="8" r="2.3" className="fill-accent-400" />
    </svg>
  );
}
