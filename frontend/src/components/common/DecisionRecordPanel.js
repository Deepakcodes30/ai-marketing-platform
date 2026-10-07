import { useState } from 'react';
import { useGetMetaDecisionRecordQuery, useGetGoogleDecisionRecordQuery } from '../../store/api/decisionRecordApi';
import Spinner from './Spinner';
import RecommendationCard from './RecommendationCard';

const CONFIDENCE_STYLES = {
  high: 'bg-green-100 text-green-700',
  medium: 'bg-amber-100 text-amber-700',
  low: 'bg-red-100 text-red-700',
};

// The versions a campaign was built from, shown on the draft card at all times (they are stored on the draft itself).
export function VersionChips({ draft }) {
  const chips = [
    draft.businessBrainVersion && `Business Brain v${draft.businessBrainVersion}`,
    draft.creativeDnaVersion && `Creative DNA v${draft.creativeDnaVersion}`,
    draft.strategyVersion && `Strategy v${draft.strategyVersion}`,
  ].filter(Boolean);
  if (!chips.length) return null;
  return (
    <p className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-gray-500">
      <span className="text-gray-400">Built from:</span>
      {chips.map((c) => (
        <span key={c} className="rounded-full bg-gray-100 px-2 py-0.5">{c}</span>
      ))}
    </p>
  );
}

function Why({ text, source }) {
  const label = source === 'platform' ? 'Platform rule' : "AI's reasoning";
  if (!text) return <p className="mt-1 text-xs italic text-gray-400">No reason was recorded for this.</p>;
  return (
    <p className="mt-1 text-sm text-gray-700">
      <span className="mr-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-500">{label}</span>
      {text}
    </p>
  );
}

function Section({ title, children }) {
  return (
    <div className="border-t border-gray-100 pt-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{title}</p>
      {children}
    </div>
  );
}

function Facts({ items }) {
  if (!items?.length) return null;
  return (
    <ul className="mt-1 list-disc pl-5 text-xs text-gray-600">
      {items.map((f, i) => (
        <li key={i}>{f}</li>
      ))}
    </ul>
  );
}

function RecordBody({ record }) {
  const [showFactors, setShowFactors] = useState(false);
  const { goal, objective, audience, creative, budget, dataUsed = [], risks = [], confidence, editedSinceProposal = [] } = record;
  const source = (s) => s?.whySource || 'ai';
  return (
    <div className="mt-3 flex flex-col gap-3 rounded-xl bg-gray-50 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-gray-500">{record.about}</p>
        <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${CONFIDENCE_STYLES[record.confidenceLevel] || CONFIDENCE_STYLES.low}`}>
          {record.confidenceLevel} confidence
        </span>
      </div>

      {editedSinceProposal.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs font-medium text-amber-800">Changed since the AI proposed it</p>
          <Facts items={editedSinceProposal} />
          <p className="mt-1 text-[11px] text-amber-700">The reasons below describe the original proposal, not these edits.</p>
        </div>
      )}

      <Section title="Goal"><p className="mt-1 text-sm text-gray-700">{goal?.text}</p></Section>
      <Section title="Objective">
        <p className="mt-1 text-sm font-medium text-ink-900">{objective?.label}</p>
        <Why text={objective?.why} source={source(objective)} />
      </Section>
      <Section title="Audience">
        {(audience?.adSets || []).map((a) => (
          <div key={a.name} className="mt-1">
            <p className="text-sm font-medium text-ink-900">{a.name}</p>
            <Facts items={a.facts} />
            {a.recommendation && (
              <div className="mt-2">
                <RecommendationCard
                  title="Recommended audience"
                  recommendation={a.recommendation.recommendation}
                  confidence={a.recommendation.confidence}
                  risk={a.recommendation.risk}
                  evidence={a.recommendation.evidence}
                  reason={a.recommendation.reason}
                  reasonSource={a.recommendation.reasonSource}
                  compact
                />
              </div>
            )}
          </div>
        ))}
        {audience?.location?.length > 0 && <Facts items={audience.location} />}
        <Why text={audience?.why} source={source(audience)} />
      </Section>
      <Section title="Creative">
        <ul className="mt-1 list-disc pl-5 text-xs text-gray-600">
          {(creative?.ads || []).map((ad, i) => (
            <li key={i}><span className="font-medium text-gray-800">{ad.headline}</span> <span className="text-gray-400">({ad.adSet})</span>{ad.detail && <> — {ad.detail}</>}</li>
          ))}
        </ul>
        {creative?.provenPattern && (
          <p className="mt-1 text-xs text-gray-600">
            Matches your proven pattern: {creative.provenPattern.parts.map((p) => `${p.count} of ${creative.provenPattern.total} ads use the winning ${p.dimension} "${String(p.value).replace(/_/g, ' ')}"`).join('; ')}.
          </p>
        )}
        <Why text={creative?.why} source={source(creative)} />
      </Section>
      <Section title="Budget">
        <p className="mt-1 text-sm font-medium text-ink-900">
          {budget?.type === 'LIFETIME' ? 'Lifetime' : 'Daily'} {Number(budget?.amount).toFixed(2)} {budget?.currency}{budget?.strategy ? ` · ${budget.strategy}` : ''}
        </p>
        <p className="text-xs text-gray-500">{budget?.decidedBy}</p>
        <Facts items={(budget?.shares || []).map((s) => `${s.adSet}: ${s.percent}% = ${Number(s.amount).toFixed(2)} ${budget.currency}`)} />
        <Why text={budget?.why} source={source(budget)} />
      </Section>
      <Section title="Data used">
        <ul className="mt-1 flex flex-col gap-1 text-xs text-gray-600">
          {dataUsed.map((d, i) => (
            <li key={i}><span className="font-medium text-gray-800">{d.label}</span>{d.detail && <span className="text-gray-500"> — {d.detail}</span>}</li>
          ))}
        </ul>
      </Section>
      <Section title="Risks">
        {risks.length === 0 ? (
          <p className="mt-1 text-xs text-gray-400">No specific risks were identified.</p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1 text-xs text-gray-700">
            {risks.map((r, i) => (
              <li key={i}>
                <span className="mr-1.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-500">{r.source === 'ai' ? 'AI-identified' : 'Platform check'}</span>
                {r.text}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Confidence">
        <p className="mt-1 text-xs text-gray-600">{confidence?.basis} ({confidence?.score} of {confidence?.max} evidence points)</p>
        <button type="button" onClick={() => setShowFactors((v) => !v)} className="mt-1 text-xs font-medium text-primary-600 hover:text-primary-700">
          {showFactors ? 'Hide' : 'Show'} how it was worked out
        </button>
        {showFactors && (
          <ul className="mt-1 flex flex-col gap-1 text-xs text-gray-600">
            {(confidence?.factors || []).map((f) => (
              <li key={f.key}><span className="font-medium text-gray-800">{f.label}</span> ({f.points}/{f.max}) — {f.note}</li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

export default function DecisionRecordPanel({ organizationId, draftId, platform = 'meta' }) {
  const [open, setOpen] = useState(false);
  const args = { organizationId, draftId };
  const meta = useGetMetaDecisionRecordQuery(args, { skip: !open || platform !== 'meta' });
  const google = useGetGoogleDecisionRecordQuery(args, { skip: !open || platform !== 'google' });
  const q = platform === 'google' ? google : meta;
  const record = q.data?.decisionRecord;

  return (
    <div className="mt-3">
      <button type="button" onClick={() => setOpen((v) => !v)} className="text-sm font-medium text-primary-600 hover:text-primary-700">
        {open ? 'Hide' : 'Why did the AI build it this way?'}
      </button>
      {open && q.isLoading && <div className="mt-3"><Spinner /></div>}
      {open && q.error && (
        <p className="mt-2 text-xs text-gray-500">{q.error?.data?.message || 'The decision record could not be loaded.'}</p>
      )}
      {open && record && <RecordBody record={record} />}
    </div>
  );
}
