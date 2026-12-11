import { useState } from 'react';
import { useSelector } from 'react-redux';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import Button from '../../components/common/Button';
import TextArea from '../../components/common/TextArea';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { ErrorState } from '../../components/common/states';
import MarketingStrategyView from '../../components/strategy/MarketingStrategyView';
import ContentStrategyView from '../../components/strategy/ContentStrategyView';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import {
  useGetStrategyQuery,
  useGenerateMarketingStrategyMutation,
  useGenerateContentStrategyMutation,
  useRemoveStrategyVersionMutation,
} from '../../store/api/strategyApi';
import { sectionStates, describeVersion, removableVersionId, strategyHeadline } from '../../utils/strategy';
import CreditCost from '../../components/common/CreditCost';

const CARD = 'rounded-lg border border-gray-200 bg-white p-5';

function SectionCard({ id, title, made, version, action, children }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={CARD}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 id={`${id}-title`} className="font-display text-base font-semibold text-ink-900">{title}</h2>
          {made && <p className="mt-0.5 text-xs text-gray-400">Made {made}{version ? ` · ${title.toLowerCase()} ${version}` : ''}</p>}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

// One strategy for the business: the marketing strategy and the content strategy side by side, saved together as numbered versions. The AI, the content
// calendar and every campaign plan read this same version, so they cannot follow two different strategies.
export default function StrategyPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const query = useGetStrategyQuery(organizationId, { skip: !organizationId });
  const [makeMarketing, { isLoading: makingMarketing, error: marketingError }] = useGenerateMarketingStrategyMutation();
  const [makeContent, { isLoading: makingContent, error: contentError }] = useGenerateContentStrategyMutation();
  const [removeVersion, { isLoading: removing, error: removeError }] = useRemoveStrategyVersionMutation();
  const [goal, setGoal] = useState('');
  const [askGoal, setAskGoal] = useState(false);
  const [openVersion, setOpenVersion] = useState(null);

  if (authLoading || workspaceLoading || query.isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  }

  const data = { current: (query.data && query.data.current) || null, versions: (query.data && query.data.versions) || [] };
  const current = data.current;
  const states = sectionStates(current);
  const newestId = removableVersionId(data.versions);
  const showGoalForm = askGoal || states.marketing.state === 'empty';

  const handleMarketing = async (e) => {
    e.preventDefault();
    try { await makeMarketing({ organizationId, goal }).unwrap(); setGoal(''); setAskGoal(false); } catch { /* shown below */ }
  };
  const handleContent = async () => { try { await makeContent(organizationId).unwrap(); } catch { /* shown below */ } };
  const handleRemove = async (versionId) => {
    if (!window.confirm('Remove the newest version? The Strategy goes back to the version before it.')) return;
    try { await removeVersion({ organizationId, versionId }).unwrap(); } catch { /* shown below */ }
  };

  return (
    <AppLayout>
      <PageHeader title="Marketing and content strategy" description="One strategy for your marketing and your content. The AI, your content calendar and your campaigns all work from the same version." />
      {query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : (
        <div className="flex flex-col gap-6">
          <p data-strategy-headline className="text-sm text-gray-500">{strategyHeadline(data)}</p>

          <SectionCard
            id="marketing"
            title="Marketing strategy"
            made={states.marketing.made}
            version={states.marketing.version ? `v${states.marketing.version}` : null}
            action={states.marketing.state === 'set' && !showGoalForm ? <button type="button" onClick={() => setAskGoal(true)} className="text-sm font-medium text-primary-600 hover:underline">Make a new one</button> : null}
          >
            {showGoalForm && (
              <form onSubmit={handleMarketing} className="mb-5 flex flex-col gap-3">
                <FormError message={marketingError?.data?.message} />
                <TextArea id="goal" label="Your goal" rows={2} placeholder="e.g. Generate ₹50 lakh revenue in six months." value={goal} onChange={(e) => setGoal(e.target.value)} required />
                <div className="flex items-center gap-3">
                  <Button type="submit" isLoading={makingMarketing} className="w-fit">Make marketing strategy</Button>
                  <CreditCost action="strategy_generate" />
                  {states.marketing.state === 'set' && <button type="button" onClick={() => setAskGoal(false)} className="text-sm text-gray-500 hover:underline">Cancel</button>}
                </div>
              </form>
            )}
            {states.marketing.state === 'set'
              ? <MarketingStrategyView strategy={current.marketing} goal={current.goal} organizationId={organizationId} />
              : <p className="text-sm text-gray-400">No marketing strategy yet. Enter a goal above and the AI will build one from your brand, products, audience and results.</p>}
          </SectionCard>

          <SectionCard
            id="content"
            title="Content strategy"
            made={states.content.made}
            version={states.content.version ? `v${states.content.version}` : null}
            action={<span className="flex items-center gap-3"><CreditCost action="content_strategy" /><Button type="button" onClick={handleContent} isLoading={makingContent} className="w-fit">{states.content.state === 'set' ? 'Make a new one' : 'Make content strategy'}</Button></span>}
          >
            <FormError message={contentError?.data?.message} />
            {states.content.state === 'set'
              ? <ContentStrategyView strategy={current.content} />
              : <p className="text-sm text-gray-400">No content strategy yet. It is built from your content pillars, audience and the marketing strategy above.</p>}
          </SectionCard>

          {data.versions.length > 0 && (
            <section id="history" aria-labelledby="history-title" className={CARD}>
              <h2 id="history-title" className="font-display text-base font-semibold text-ink-900">Saved versions</h2>
              <p className="mt-0.5 text-xs text-gray-400">Every time a section is made, a new version is saved with both sections. Older versions are kept as history.</p>
              <FormError message={removeError?.data?.message} />
              <ul className="mt-3 divide-y divide-gray-100">
                {data.versions.map((v) => {
                  const d = describeVersion(v);
                  const open = openVersion === v.id;
                  return (
                    <li key={v.id} className="py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm text-ink-900"><span className="font-medium">{d.title}</span> · {d.line}</p>
                          <p className="text-xs text-gray-400">{d.date}{d.imported ? ' · carried over from your earlier strategies' : ''}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <button type="button" onClick={() => setOpenVersion(open ? null : v.id)} aria-expanded={open} className="text-sm font-medium text-primary-600 hover:underline">{open ? 'Hide' : 'View'}</button>
                          {v.id === newestId && <button type="button" onClick={() => handleRemove(v.id)} disabled={removing} className="text-sm text-gray-400 hover:text-danger-500">Remove</button>}
                        </div>
                      </div>
                      {open && (
                        <div className="mt-4 flex flex-col gap-6 rounded-lg bg-gray-50 p-4">
                          <div><p className="mb-3 font-display text-sm font-semibold text-ink-900">Marketing strategy</p>{v.marketing ? <MarketingStrategyView strategy={v.marketing} goal={v.goal} organizationId={organizationId} trackable={false} /> : <p className="text-sm text-gray-400">Not made yet at this version.</p>}</div>
                          <div><p className="mb-3 font-display text-sm font-semibold text-ink-900">Content strategy</p>{v.content ? <ContentStrategyView strategy={v.content} /> : <p className="text-sm text-gray-400">Not made yet at this version.</p>}</div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
    </AppLayout>
  );
}
