import AnalyticsPage from '../../components/analytics/AnalyticsPage';
import ExperimentsView from '../../components/ads/ExperimentsView';

// Experiments compare ads inside a Meta or Google campaign and report what was learned, so they sit with Analytics. Advanced: nothing here is needed to run campaigns.
export default function AnalyticsExperimentsPage() {
  return <AnalyticsPage title="Experiments" intro="Test one change at a time. A winner is only called when the evidence is real, and what is learned flows into AI Insights."><ExperimentsView /></AnalyticsPage>;
}
