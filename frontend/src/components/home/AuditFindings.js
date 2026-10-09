import { useGetMarketingAuditsQuery } from '../../store/api/marketingAuditApi';
import { auditFindings } from '../../utils/home';
import Section from './Section';

// The latest marketing audit's weakest areas. Shown only when an audit has been run; running one stays on the audit page.
export default function AuditFindings({ organizationId }) {
  const state = useGetMarketingAuditsQuery(organizationId, { skip: !organizationId });
  const a = auditFindings(state.currentData?.audits);
  if (!state.isLoading && !state.isError && (!a || a.findings.length === 0)) return null;
  return (
    <Section id="audit" title="From your latest audit" link={{ href: '/marketing-audit', label: 'Full audit' }} state={state} lines={3}>
      {a && (
        <ul className="divide-y divide-gray-100">
          {a.findings.map((f) => (
            <li key={f.key} className="py-2.5 first:pt-0">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{f.label} · {f.score}/100</p>
              <p className="mt-0.5 text-sm text-ink-900">{f.text}</p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
