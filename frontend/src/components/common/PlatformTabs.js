// A real registry of ad platforms this feature supports, not two
// hardcoded buttons - adding a third platform later (or a fourth) means
// adding one entry here, not restructuring every page that uses this.
export const AD_PLATFORMS = [
  { key: 'meta', label: 'Meta' },
  { key: 'google', label: 'Google' },
];

export default function PlatformTabs({ value, onChange }) {
  return (
    <div className="mb-4 flex gap-1 border-b border-gray-100">
      {AD_PLATFORMS.map((platform) => (
        <button
          key={platform.key}
          type="button"
          onClick={() => onChange(platform.key)}
          className={`border-b-2 px-4 py-2 text-sm font-medium transition ${
            value === platform.key ? 'border-primary-500 text-primary-700' : 'border-transparent text-gray-400 hover:text-ink-900'
          }`}
        >
          {platform.label}
        </button>
      ))}
    </div>
  );
}
