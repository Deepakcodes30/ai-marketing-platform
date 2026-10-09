import AdsPage from '../../components/ads/AdsPage';
import ExperimentsView from '../../components/ads/ExperimentsView';

// The original address, kept so old links and bookmarks still work. It shows the same Experiments view as Ads → Experiments.
export default function ExperimentsPage() {
  return <AdsPage title="Experiments" intro="Test one change at a time. A winner is only called when the evidence is real, and what is learned flows into the Learning Loop." hideCreate><ExperimentsView /></AdsPage>;
}
