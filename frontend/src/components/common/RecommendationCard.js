// A recommendation is never just "do this". It states what, how confident, the evidence behind it, the risk and the reason - the same shape for audiences
// in a new campaign and for optimizer recommendations.
const LEVEL_STYLES = {
  high: 'bg-green-100 text-green-700',
  medium: 'bg-amber-100 text-amber-700',
  low: 'bg-red-100 text-red-700',
};
// For RISK the colours run the other way: high risk is the bad one.
const RISK_STYLES = {
  low: 'bg-green-100 text-green-700',
  medium: 'bg-amber-100 text-amber-700',
  high: 'bg-red-100 text-red-700',
};

const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);

export default function RecommendationCard({ title, recommendation, confidence, evidence = [], risk, reason, reasonSource = 'ai', compact = false }) {
  return (
    <div className={`rounded-lg border border-gray-200 bg-white ${compact ? 'p-3' : 'p-4'}`}>
      {recommendation && (
        <>
          {title && <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{title}</p>}
          <p className="text-sm font-medium text-ink-900">{recommendation}</p>
        </>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {confidence && (
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${LEVEL_STYLES[confidence.level] || LEVEL_STYLES.low}`} title={confidence.basis}>
            Confidence: {cap(confidence.level)}
          </span>
        )}
        {risk && (
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${RISK_STYLES[risk.level] || RISK_STYLES.medium}`}>Risk: {cap(risk.level)}</span>
        )}
      </div>
      {evidence.length > 0 && (
        <div className="mt-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Evidence</p>
          <ul className="mt-0.5 list-disc pl-5 text-xs text-gray-700">
            {evidence.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {risk?.reasons?.length > 0 && (
        <div className="mt-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Risk</p>
          <ul className="mt-0.5 list-disc pl-5 text-xs text-gray-700">
            {risk.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-2">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Reason</p>
        {reason ? (
          <p className="mt-0.5 text-xs text-gray-700">
            <span className="mr-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-500">{reasonSource === 'ai' ? "AI's reasoning" : 'Platform rule'}</span>
            {reason}
          </p>
        ) : (
          <p className="mt-0.5 text-xs italic text-gray-400">No reason was recorded.</p>
        )}
      </div>
    </div>
  );
}
