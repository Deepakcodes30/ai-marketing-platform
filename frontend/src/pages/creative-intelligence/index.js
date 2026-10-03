import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetCreativeIntelligenceReportQuery,
  useAnalyzeAllCreativesMutation,
} from '../../store/api/creativeIntelligenceApi';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const SORT_OPTIONS = [
  { key: 'roas', label: 'ROAS' },
  { key: 'ctr', label: 'CTR' },
  { key: 'spend', label: 'Spend' },
  { key: 'conversions', label: 'Conversions' },
];

function AttributeTag({ label, value }) {
  if (!value) return null;
  return (
    <span className="inline-block rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600" title={label}>
      {value}
    </span>
  );
}

export default function CreativeIntelligencePage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [sortKey, setSortKey] = useState('roas');

  const { data, isLoading: reportLoading } = useGetCreativeIntelligenceReportQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const [analyzeAll, { isLoading: analyzing, data: analyzeResult }] = useAnalyzeAllCreativesMutation();

  if (authLoading || workspaceLoading || reportLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const rows = [...(data?.rows || [])].sort((a, b) => {
    const av = a.performance?.[sortKey] != null ? Number(a.performance[sortKey]) : -Infinity;
    const bv = b.performance?.[sortKey] != null ? Number(b.performance[sortKey]) : -Infinity;
    return bv - av;
  });

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Creative Intelligence</h1>
          <p className="mt-1 text-base text-gray-500">Every launched ad, tagged and connected to its real performance.</p>
        </div>
        <Button type="button" onClick={() => analyzeAll(activeOrganizationId)} isLoading={analyzing} className="text-sm">
          Analyze new ads
        </Button>
      </div>

      <Notice message="Analyzes ads that have actually been created on Meta and have real performance data - not raw Creative Studio assets sitting unused. Run Campaign Builder first, then come back here once campaigns have some delivery." />
      {analyzeResult && (
        <div className="mt-3">
          <Notice
            message={
              analyzeResult.analyzedCount > 0
                ? `Analyzed ${analyzeResult.analyzedCount} new ad(s).`
                : 'No new ads to analyze — everything eligible is already tagged.'
            }
          />
        </div>
      )}

      {rows.length === 0 ? (
        <p className="mt-8 text-sm text-gray-400">
          No analyzed ads yet. Once a campaign is approved and created, click &ldquo;Analyze new ads&rdquo; above.
        </p>
      ) : (
        <>
          <div className="mt-6 flex items-center gap-2">
            <span className="text-xs font-medium text-gray-500">Sort by</span>
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSortKey(opt.key)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${sortKey === opt.key ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500'}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-col gap-3">
            {rows.map((row) => (
              <div key={row.campaignDraftAdId} className="rounded-2xl bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-medium text-ink-900">{row.adName}</p>
                    <p className="text-xs text-gray-400">{row.campaignName}</p>
                  </div>
                  {row.performance ? (
                    <div className="grid grid-cols-4 gap-4 text-right">
                      <div>
                        <p className="text-xs text-gray-400">Spend</p>
                        <p className="text-sm font-semibold text-ink-900">{Number(row.performance.spend).toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-400">CTR</p>
                        <p className="text-sm font-semibold text-ink-900">{row.performance.ctr ? `${Number(row.performance.ctr).toFixed(2)}%` : '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-400">Conversions</p>
                        <p className="text-sm font-semibold text-ink-900">{row.performance.conversions ?? '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-400">ROAS</p>
                        <p className="text-sm font-semibold text-ink-900">{row.performance.roas != null ? `${row.performance.roas.toFixed(2)}x` : '—'}</p>
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs text-gray-400">No performance data yet</span>
                  )}
                </div>

                <p className="mt-2 text-sm text-gray-600">{row.attributes.message}</p>
                <p className="mt-1 text-xs text-gray-400">{row.attributes.visual}</p>

                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-gray-100 pt-3">
                  <AttributeTag label="Hook" value={row.attributes.hook} />
                  <AttributeTag label="Format" value={row.attributes.format} />
                  <AttributeTag label="Product" value={row.attributes.product} />
                  <AttributeTag label="Audience" value={row.attributes.audience} />
                  <AttributeTag label="CTA" value={row.attributes.ctaCategory} />
                  <AttributeTag label="Length" value={row.attributes.lengthCategory} />
                  <AttributeTag label="Emotion" value={row.attributes.emotion} />
                  <AttributeTag label="Funnel stage" value={row.attributes.funnelStage} />
                  <AttributeTag label="Angle" value={row.attributes.angle} />
                  <AttributeTag label="Offer" value={row.attributes.offer} />
                  <AttributeTag label="Placement" value={row.attributes.placement} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </AppLayout>
  );
}
