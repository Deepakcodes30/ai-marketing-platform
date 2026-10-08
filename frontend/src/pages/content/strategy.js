import Link from 'next/link';
import { useSelector } from 'react-redux';
import AppLayout from '../../components/layout/AppLayout';
import Spinner from '../../components/common/Spinner';
import Section from '../../components/home/Section';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import { useGetContentStrategiesQuery } from '../../store/api/contentStrategyApi';
import { useGetContentPillarsQuery } from '../../store/api/contentPillarApi';
import { useGetBrandVoiceQuery } from '../../store/api/brandVoiceApi';
import { STRATEGY_PARTS, strategySummary, pillarSummary, voiceSummary, readiness } from '../../utils/strategyHub';

const part = (key) => STRATEGY_PARTS.find((p) => p.key === key);

function Card({ spec, state, children, empty }) {
  const loading = state.isLoading; const failed = state.isError && !loading;
  return (
    <section id={spec.key} aria-labelledby={`${spec.key}-title`} className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={`${spec.key}-title`} className="font-display text-base font-semibold text-ink-900">{spec.title}</h2>
        <Link href={spec.href} className="shrink-0 text-xs font-medium text-primary-600 hover:underline">{empty ? spec.create : spec.manage}</Link>
      </div>
      <p className="mt-1 text-sm text-gray-500">{spec.usedFor}</p>
      <div className="mt-3 text-sm text-ink-900">
        {loading ? <div className="animate-pulse space-y-2" role="status" aria-label="Loading"><div className="h-3.5 w-2/3 rounded bg-gray-100" /></div>
          : failed ? <p className="text-gray-500">This could not be loaded. <button type="button" onClick={() => state.refetch()} className="font-medium text-primary-600 hover:underline">Try again</button></p>
            : children}
      </div>
    </section>
  );
}

// Where the things that shape every piece of content live. They work in the background; this page shows what the AI is currently using and links to the
// existing pages where each is edited. Nothing is stored or edited here.
export default function StrategyAndVoicePage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const strategies = useGetContentStrategiesQuery(organizationId, skip);
  const pillars = useGetContentPillarsQuery(organizationId, skip);
  const voice = useGetBrandVoiceQuery(organizationId, skip);
  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;

  const st = strategies.data ? strategySummary(strategies.data.strategies) : null;
  const pl = pillars.data ? pillarSummary(pillars.data.pillars) : null;
  const vo = voice.data ? voiceSummary(voice.data.profile) : null;
  const line = readiness({ strategy: st, pillars: pl, voice: vo });

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Strategy &amp; voice</h1>
      <p className="mt-1 text-sm text-gray-500">These shape everything the AI writes. You set them once; you do not need to choose them each time you create content.</p>
      {line && <p id="readiness" className="mt-4 rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">{line}</p>}
      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card spec={part('strategy')} state={strategies} empty={st && st.state === 'empty'}>
          {st && (st.state === 'empty' ? <p className="text-gray-400">No strategy yet.</p> : <><p>Latest from {st.updated || 'an earlier date'}.</p>{st.frequency && <p className="mt-1 text-gray-600">{st.frequency}</p>}</>)}
        </Card>
        <Card spec={part('pillars')} state={pillars} empty={pl && pl.state === 'empty'}>
          {pl && (pl.state === 'empty' ? <p className="text-gray-400">No pillars yet.</p> : <><p>{pl.count} {pl.count === 1 ? 'pillar' : 'pillars'}</p><ul className="mt-2 flex flex-wrap gap-1.5">{pl.names.map((n) => <li key={n} className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700">{n}</li>)}{pl.more > 0 && <li className="px-1 py-1 text-xs text-gray-400">+{pl.more} more</li>}</ul></>)}
        </Card>
        <Card spec={part('voice')} state={voice} empty={vo && vo.state === 'empty'}>
          {vo && (vo.state === 'empty' ? <p className="text-gray-400">No voice set yet.</p> : (
            <ul className="flex flex-col gap-1">
              {vo.tone && <li><span className="text-gray-500">Tone:</span> {vo.tone}</li>}
              {vo.style && <li><span className="text-gray-500">Sentences:</span> {vo.style}</li>}
              {vo.wordsToUse.length > 0 && <li><span className="text-gray-500">Words to use:</span> {vo.wordsToUse.join(', ')}</li>}
              {vo.wordsToAvoid.length > 0 && <li><span className="text-gray-500">Words to avoid:</span> {vo.wordsToAvoid.join(', ')}</li>}
              {vo.rules > 0 && <li><span className="text-gray-500">Rules:</span> {vo.rules}</li>}
            </ul>
          ))}
        </Card>
      </div>
      <p className="mt-6 text-sm text-gray-500">Your <Link href="/business-brain" className="font-medium text-primary-600 hover:underline">Business Brain</Link> and <Link href="/personas" className="font-medium text-primary-600 hover:underline">customer personas</Link> also feed the AI.</p>
    </AppLayout>
  );
}
