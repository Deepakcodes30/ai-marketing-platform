import AdsPage from '../../components/ads/AdsPage';
import ExperimentsView from '../../components/ads/ExperimentsView';

// Experiments compare ads inside a Meta or Google campaign, so they sit with Ads. Advanced: nothing here is needed to run campaigns.
export default function AdsExperimentsPage() {
  return <AdsPage title="Experiments" intro="Test one change at a time. A winner is only called when the evidence is real, and what is learned flows into the Learning Loop." hideCreate><ExperimentsView /></AdsPage>;
}
