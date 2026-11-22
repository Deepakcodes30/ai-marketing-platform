import { useRouter } from 'next/router';
import { AD_PLATFORMS, platformFrom } from '../../utils/ads';

// Meta | Google, kept in the address (?platform=google) so it survives a refresh and can be linked to. Returns the chosen platform to the page via `value`.
export function usePlatform() {
  const router = useRouter();
  return platformFrom(router.query.platform);
}

export default function PlatformSwitch() {
  const router = useRouter();
  const value = platformFrom(router.query.platform);
  const choose = (key) => router.replace({ pathname: router.pathname, query: { ...router.query, platform: key } }, undefined, { shallow: true });
  return (
    <div role="tablist" aria-label="Platform" className="inline-flex gap-1 border-b border-gray-200">
      {AD_PLATFORMS.map((p) => (
        <button key={p.key} type="button" role="tab" aria-selected={value === p.key} onClick={() => choose(p.key)}
          className={`-mb-px border-b-2 px-4 py-1.5 text-sm font-medium transition ${value === p.key ? 'border-primary-500 text-ink-900' : 'border-transparent text-gray-600 hover:text-ink-900'}`}>{p.label}</button>
      ))}
    </div>
  );
}
