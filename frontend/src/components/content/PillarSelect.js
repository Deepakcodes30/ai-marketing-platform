// The content pillar for a hook, caption or script: chosen from the business's own pillars, or left to the AI. The value is the pillar's name (what the generators take);
// an empty value means "let the AI choose".
import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useGetContentPillarsQuery } from '../../store/api/contentPillarApi';

export default function PillarSelect({ value, onChange, id = 'pillarName' }) {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const { data, isLoading } = useGetContentPillarsQuery(organizationId, { skip: !organizationId });
  const pillars = data?.pillars || [];
  const known = !value || pillars.some((p) => p.name === value);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-gray-700">Content pillar</label>
      <select
        id={id}
        name={id}
        value={value}
        disabled={isLoading}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-ink-900 shadow-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-200 disabled:bg-gray-100"
      >
        <option value="">Let the AI choose</option>
        {!known && <option value={value}>{value}</option>}
        {pillars.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
      </select>
      {!isLoading && pillars.length === 0 && (
        <p data-no-pillars className="text-xs text-gray-400">No pillars yet. <Link href="/content-pillars" className="font-medium text-primary-600 hover:underline">Add your content pillars</Link> to choose one here.</p>
      )}
    </div>
  );
}
