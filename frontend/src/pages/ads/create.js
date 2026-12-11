import { Check } from 'lucide-react';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import AdsPage from '../../components/ads/AdsPage';
import PlatformSwitch, { usePlatform } from '../../components/ads/PlatformSwitch';
import Advanced from '../../components/common/Advanced';
import BudgetFields from '../../components/common/BudgetFields';
import { useGetMetaAdAccountsQuery } from '../../store/api/metaAdsApi';
import { useGetGoogleAdAccountsQuery } from '../../store/api/googleAdsApi';
import { useGenerateCampaignPlanMutation } from '../../store/api/campaignPlannerApi';
import { useGenerateGoogleCampaignPlanMutation } from '../../store/api/googleCampaignPlannerApi';
import { useGenerateCampaignDraftMutation, useApproveCampaignDraftMutation, useRejectCampaignDraftMutation, useGetEligiblePagesQuery } from '../../store/api/campaignBuilderApi';
import ProvenanceNotice from '../../components/learning/ProvenanceNotice';
import CampaignReviewPanel, { PlanOutOfDate, PlanUse, BlockedNote, useCampaignReview } from '../../components/common/CampaignReviewPanel';
import { outOfDate, withReuse } from '../../utils/campaignReview';
import { campaignExtrasChanged } from '../../utils/disclosure';
import { platformLabel, MANAGE_HREF } from '../../utils/ads';
import {
  STEPS, stepIndex, goalError, planPayload, connectedAccounts, accountLabel, recommendationRows, recommendationHeadline, defaultPage, SPECIAL_CATEGORIES,
  buildError, draftPayload, googleBuildHref, defaultEndDate, minEndDate, draftSummary,
} from '../../utils/createCampaign';
import CreditCost from '../../components/common/CreditCost';

const FIELD = 'w-full rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-ink-900 outline-none focus:ring-2 focus:ring-primary-400 disabled:bg-gray-100';
const PRIMARY = 'rounded-lg bg-primary-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-600 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY = 'rounded-lg bg-gray-100 px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-200 disabled:opacity-50';
const apiMessage = (r) => (r && r.error && ((r.error.data && r.error.data.message) || 'Something went wrong. Please try again.')) || null;

// Where the person is in the four steps: finished steps are checked, the current one is filled, the rest are outlined.
function Progress({ step }) {
  const at = stepIndex(step);
  return (
    <ol aria-label="Progress" className="mb-7 flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {STEPS.map((s, i) => (
        <li key={s.key} data-step={s.key} aria-current={i === at ? 'step' : undefined} className={`flex items-center gap-2 ${i === at ? 'font-medium text-ink-900' : i < at ? 'text-primary-700' : 'text-gray-500'}`}>
          <span aria-hidden="true" className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${i < at ? 'bg-primary-500 text-white' : i === at ? 'bg-ink-900 text-white' : 'border border-gray-300 text-gray-500'}`}>{i < at ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
          {s.label}
        </li>
      ))}
    </ol>
  );
}

function ErrorLine({ message }) { return message ? <p role="alert" className="mt-3 text-sm text-danger-600">{message}</p> : null; }

export default function CreateCampaignPage() {
  const platform = usePlatform();
  const label = platformLabel(platform);
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const metaAccounts = useGetMetaAdAccountsQuery(organizationId, skip);
  const googleAccounts = useGetGoogleAdAccountsQuery(organizationId, skip);
  const [planMeta, { isLoading: planningMeta }] = useGenerateCampaignPlanMutation();
  const [planGoogle, { isLoading: planningGoogle }] = useGenerateGoogleCampaignPlanMutation();
  const [build, { isLoading: building }] = useGenerateCampaignDraftMutation();
  const [approve, { isLoading: approving }] = useApproveCampaignDraftMutation();
  const [reject, { isLoading: rejecting }] = useRejectCampaignDraftMutation();

  const [step, setStep] = useState('goal');
  const [goal, setGoal] = useState('');
  const [budgetType, setBudgetType] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [adAccountId, setAdAccountId] = useState('');
  const [currencyText, setCurrencyText] = useState('');
  const [plan, setPlan] = useState(null);
  const [planFor, setPlanFor] = useState(null);
  const [pageChoice, setPageChoice] = useState(null);
  const [endDate, setEndDate] = useState(defaultEndDate());
  const [special, setSpecial] = useState('NONE');
  const [draft, setDraft] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState(null);
  const [touched, setTouched] = useState(false);
  const [stale, setStale] = useState(null); // a plan that no longer matches: what changed, and the two ways forward
  // Arriving from "Create more like this": the goal is suggested once, and the person can change it.
  const router = useRouter();
  useEffect(() => {
    if (!router.isReady) return;
    const g = Array.isArray(router.query.goal) ? router.query.goal[0] : router.query.goal;
    if (typeof g === 'string' && g.trim()) setGoal((prev) => prev || g.slice(0, 1000));
  }, [router.isReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const accountsQuery = platform === 'google' ? googleAccounts : metaAccounts;
  const accounts = connectedAccounts(accountsQuery.data && accountsQuery.data.adAccounts);
  const account = accounts.find((a) => String(a.id) === adAccountId);
  // A choice made for the other platform is not carried over.
  const accountId = account ? adAccountId : '';
  const currency = (account && (account.currency || account.currencyCode)) || currencyText.toUpperCase();
  const pages = useGetEligiblePagesQuery({ organizationId, adAccountId: accountId }, { skip: !organizationId || !accountId || platform !== 'meta' || step !== 'recommend' });
  const eligible = (pages.data && pages.data.pages) || [];
  const pageId = pageChoice === null ? defaultPage(eligible) : pageChoice;

  const form = { platform, goal, budgetType, budgetAmount, adAccountId: accountId, currency };
  const problem = goalError(form) || (!currency || currency.length !== 3 ? 'Enter the 3-letter currency of this ad account.' : null);

  const review = useCampaignReview('meta', organizationId, step === 'review' ? draft : null);
  const restart = () => { setStale(null); setStep('goal'); setPlan(null); setPlanFor(null); setDraft(null); setMessage(null); setConfirming(false); setPageChoice(null); setTouched(false); };

  const recommend = async (e) => {
    e.preventDefault(); setTouched(true); setMessage(null); if (problem) return;
    const payload = { organizationId, ...planPayload(form) };
    const r = platform === 'google' ? await planGoogle(payload) : await planMeta(payload);
    if (r.data && r.data.plan) { setPlan(r.data.plan); setPlanFor(platform); setStep('recommend'); } else setMessage(apiMessage(r));
  };

  const approveAndBuild = async (reuse = false) => {
    setMessage(null); setStale(null);
    const err = buildError({ pageId, endDate }); if (err) { setMessage(err); return; }
    const request = { organizationId, ...draftPayload({ plan, goal, budgetType, budgetAmount, adAccountId: accountId, pageId, endDate, specialAdCategory: special }) };
    const r = await build(reuse === true ? withReuse(request) : request);
    const old = outOfDate(r.error);
    if (old) { setStale(old); return; }
    if (r.data && r.data.draft) { setDraft(r.data.draft); setStep('review'); } else setMessage(apiMessage(r));
  };
  const approveDraft = async () => {
    setMessage(null);
    const r = await approve({ organizationId, draftId: draft.id });
    if (r.data && r.data.draft) { setDraft((d) => ({ ...d, ...r.data.draft })); setStep('done'); } else setMessage(apiMessage(r));
    setConfirming(false);
  };
  const rejectDraft = async () => { const r = await reject({ organizationId, draftId: draft.id }); if (r.data) restart(); else setMessage(apiMessage(r)); };

  const rows = recommendationRows(planFor || platform, plan);
  const sum = draftSummary(draft);
  const noAccount = !accountsQuery.isLoading && accounts.length === 0;

  return (
    <AdsPage title="Create campaign" intro="Tell us the goal. We recommend a plan, you review it, and nothing goes live until you approve." platform={platform} hideCreate
      switcher={step === 'goal' ? <PlatformSwitch /> : null}>
      <div className="max-w-3xl">
        <Progress step={step} />

        {step === 'goal' && (
          <form id="create-goal" onSubmit={recommend} noValidate className="flex flex-col gap-5 rounded-2xl bg-white p-6 shadow-sm">
            <div>
              <label htmlFor="goal" className="block text-sm font-medium text-gray-700">What do you want to achieve?</label>
              <textarea id="goal" rows={3} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. Get more purchases of our leather backpacks" className={`${FIELD} mt-1.5`} />
            </div>
            {noAccount ? (
              <p id="no-account" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">{label} is not connected yet. <Link href={MANAGE_HREF[platform]} className="font-medium underline">Connect {label}</Link> to create a campaign.</p>
            ) : (
              <div>
                <label htmlFor="adAccountId" className="block text-sm font-medium text-gray-700">Ad account</label>
                <select id="adAccountId" value={accountId} onChange={(e) => { setAdAccountId(e.target.value); setPageChoice(null); }} className={`${FIELD} mt-1.5 max-w-sm`}>
                  <option value="" disabled>Choose an ad account</option>
                  {accounts.map((a) => <option key={a.id} value={String(a.id)}>{accountLabel(a)}</option>)}
                </select>
              </div>
            )}
            {platform === 'meta' ? (
              <BudgetFields idPrefix="create" budgetType={budgetType} onTypeChange={setBudgetType} budgetAmount={budgetAmount} onAmountChange={setBudgetAmount} currency={currency} />
            ) : (
              <div className="w-56">
                <label htmlFor="create-amount" className="block text-sm font-medium text-gray-700">Daily budget{currency ? ` (${currency})` : ''}</label>
                <input id="create-amount" type="number" min="0" step="0.01" value={budgetAmount} onChange={(e) => setBudgetAmount(e.target.value)} className={`${FIELD} mt-1.5`} />
                <p className="mt-1 text-xs text-gray-400">Spent each day.</p>
              </div>
            )}
            {account && !(account.currency || account.currencyCode) && (
              <div className="w-32"><label htmlFor="currency" className="block text-sm font-medium text-gray-700">Currency</label><input id="currency" maxLength={3} value={currencyText} onChange={(e) => setCurrencyText(e.target.value)} className={`${FIELD} mt-1.5 uppercase`} /></div>
            )}
            {touched && problem && <p id="goal-problem" role="alert" className="text-sm text-danger-600">{problem}</p>}
            <ErrorLine message={message} />
            <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={planningMeta || planningGoogle || noAccount} className={`${PRIMARY} w-fit`}>{planningMeta || planningGoogle ? 'Working out a plan…' : 'Get my recommendation'}</button><CreditCost action="campaign_plan" /></div>
          </form>
        )}

        {step === 'recommend' && plan && (
          <section id="recommendation" aria-label="Recommendation" className="rounded-2xl bg-white p-6 shadow-sm">
            <h2 className="font-display text-lg font-semibold text-ink-900">{recommendationHeadline(planFor, plan)}</h2>
            {plan.reasoning && <p className="mt-2 text-sm text-gray-600">{plan.reasoning}</p>}
            <dl className="mt-5 divide-y divide-gray-100 border-t border-gray-100">
              {rows.map((r) => (
                <div key={r.key} data-row={r.key} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr]">
                  <dt className="text-xs font-medium uppercase tracking-wide text-gray-400">{r.label}</dt>
                  <dd className="text-sm text-ink-900">{r.lines ? <ul className="flex flex-col gap-1">{r.lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : <span className="whitespace-pre-line">{r.value}</span>}</dd>
                </div>
              ))}
            </dl>

            {planFor === 'meta' ? (
              <div id="build-details" className="mt-5 flex flex-col gap-4 rounded-xl bg-gray-50 p-4">
                <p className="text-sm font-medium text-ink-900">Before we build</p>
                {accountId && !pages.isFetching && eligible.length === 0 ? (
                  <p id="no-page" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">No connected Facebook Page can be used with this ad account. <Link href="/settings/accounts?view=social" className="font-medium underline">Connect a Page</Link> that shares the account&apos;s Business Manager first.</p>
                ) : (
                  <div><label htmlFor="pageId" className="block text-sm font-medium text-gray-700">Facebook Page</label>
                    <select id="pageId" value={pageId} disabled={pages.isFetching} onChange={(e) => setPageChoice(e.target.value)} className={`${FIELD} mt-1.5 max-w-sm`}>
                      <option value="" disabled>Choose a Page</option>
                      {eligible.map((p) => <option key={p.id} value={String(p.id)}>{p.accountName || p.platformAccountId}</option>)}
                    </select></div>
                )}
                <Advanced id="more-options" label="More options" className="" changed={campaignExtrasChanged({ endDate, special }, defaultEndDate()).length} forceOpen={Boolean(message) && /end date/i.test(message)}>
                  <div className="mt-3 flex flex-wrap gap-4">
                    <div><label htmlFor="endDate" className="block text-sm font-medium text-gray-700">Run until</label><input id="endDate" type="date" min={minEndDate()} value={endDate} onChange={(e) => setEndDate(e.target.value)} className={`${FIELD} mt-1.5`} /></div>
                  <div><label htmlFor="special" className="block text-sm font-medium text-gray-700">Special ad category</label>
                    <select id="special" value={special} onChange={(e) => setSpecial(e.target.value)} className={`${FIELD} mt-1.5`}>{SPECIAL_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                </div>
                </Advanced>
                <p className="text-xs text-gray-500">Nothing is created on Meta yet. You review the finished campaign first.</p>
              </div>
            ) : (
              <p id="google-next" className="mt-5 rounded-xl bg-gray-50 p-4 text-sm text-gray-600">Google needs a few answers only you can give (where it runs, how conversions are tracked, the EU political ads declaration). Next you will see them with this recommendation already filled in.</p>
            )}
            <ErrorLine message={message} />
            <PlanOutOfDate details={stale} busy={building} onReuse={() => approveAndBuild(true)} onNewPlan={restart} />
            <div className="mt-5 flex flex-wrap gap-2">
              {planFor === 'meta'
                ? <><button type="button" onClick={() => approveAndBuild()} disabled={building || !pageId} className={PRIMARY}>{building ? 'Building your campaign…' : 'Approve & build'}</button><CreditCost action="campaign_draft" className="self-center" /></>
                : <Link href={googleBuildHref({ plan, goal, budgetAmount, adAccountId: accountId })} className={PRIMARY}>Approve & build</Link>}
              <button type="button" onClick={restart} className={SECONDARY}>Change my goal</button>
            </div>
          </section>
        )}

        {(step === 'review' || step === 'done') && sum && (
          <section id="review" aria-label="Review" className="rounded-2xl bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="font-display text-lg font-semibold text-ink-900">{step === 'done' && sum.created ? 'Your campaign is created' : step === 'done' ? 'Approved' : 'Review your campaign'}</h2><p className="mt-1 text-sm text-gray-500">{sum.name}</p></div>
              <span id="draft-status" className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">{step === 'review' && sum.editable && !review.canApprove ? 'Needs fixes before approval' : sum.statusText}</span>
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-xs uppercase tracking-wide text-gray-400">Budget</dt><dd className="text-ink-900">{sum.budget}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-gray-400">Ad account</dt><dd className="text-ink-900">{sum.account || '-'}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-gray-400">Facebook Page</dt><dd className="text-ink-900">{sum.page || '-'}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-gray-400">Structure</dt><dd className="text-ink-900">{sum.adSets} ad {sum.adSets === 1 ? 'set' : 'sets'}, {sum.ads} {sum.ads === 1 ? 'ad' : 'ads'}</dd></div>
            </dl>
            {draft && draft.id && <ProvenanceNotice organizationId={organizationId} targetType="meta_campaign_draft" targetId={draft.id} />}
            {draft && <PlanUse draft={draft} />}
            {step === 'review' && sum.editable && draft && <CampaignReviewPanel platform="meta" organizationId={organizationId} draft={draft} />}
            {step === 'review' && sum.editable && review.canApprove && <p className="mt-4 rounded-lg border border-primary-100 bg-primary-50 px-3.5 py-2.5 text-sm text-primary-700">The build checks passed. Nothing exists on Meta yet, and everything is created paused even after you approve.</p>}
            {sum.created && <p id="created-note" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">Created paused on Meta. Switch it on in Meta Ads Manager when you are ready to spend.</p>}
            {sum.failed && <p id="failed-note" role="alert" className="mt-4 text-sm text-danger-600">{sum.error || 'Creation failed.'} <button type="button" onClick={approveDraft} disabled={approving} className="font-medium underline">Try again</button></p>}
            <ErrorLine message={message} />
            {step === 'review' && sum.editable && !confirming && !review.canApprove && <BlockedNote blockers={review.blockers} />}
            {step === 'review' && sum.editable && !confirming && (
              <div className="mt-5 flex flex-wrap gap-2">
                <button type="button" onClick={() => setConfirming(true)} disabled={!review.canApprove} className={PRIMARY}>Approve campaign</button>
                <button type="button" onClick={rejectDraft} disabled={rejecting} className={SECONDARY}>Start over</button>
                <Link href="/ads/campaigns?view=drafts" className="px-2 py-2.5 text-sm font-medium text-primary-600 hover:underline">Edit details</Link>
              </div>
            )}
            {confirming && (
              <div id="confirm" className="mt-5 rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
                <p className="text-sm font-medium text-amber-900">Confirm before creating real objects on Meta</p>
                <p className="mt-1 text-sm text-amber-800">This creates {sum.objects} real objects on your Meta ad account (1 campaign, {sum.adSets} ad {sum.adSets === 1 ? 'set' : 'sets'}, {sum.ads} {sum.ads === 1 ? 'ad' : 'ads'}), all <strong>paused</strong>. Nothing starts spending until you switch it on in Meta Ads Manager.</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setConfirming(false)} className={SECONDARY}>Cancel</button>
                  <button type="button" onClick={approveDraft} disabled={approving} className={PRIMARY}>{approving ? 'Creating…' : 'Yes, create it'}</button>
                </div>
              </div>
            )}
            {step === 'done' && <div className="mt-5 flex gap-4 text-sm"><Link href="/ads/campaigns" className="font-medium text-primary-600 hover:underline">See your campaigns</Link><button type="button" onClick={restart} className="font-medium text-gray-500 hover:underline">Create another</button></div>}
          </section>
        )}
      </div>
    </AdsPage>
  );
}
