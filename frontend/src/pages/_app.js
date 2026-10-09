import { Provider } from 'react-redux';
import { store } from '../store/store';
import AuthBootstrap from '../components/auth/AuthBootstrap';
import UsageTracker from '../components/common/UsageTracker';
import OrganizationBoundary from '../components/layout/OrganizationBoundary';
import '../styles/globals.css';

export default function App({ Component, pageProps }) {
  // Pages that must render immediately and completely for any visitor,
  // with no dependency on auth state - the privacy policy is read by
  // people (and automated reviewers, e.g. Meta's own app review) who
  // are never logged in and should never see a stuck loading spinner
  // tied to a token-refresh call. Every other page's behavior is
  // completely unchanged.
  if (Component.publicPage) {
    return (
      <Provider store={store}>
        <Component {...pageProps} />
      </Provider>
    );
  }

  return (
    <Provider store={store}>
      <AuthBootstrap>
        <UsageTracker />
        <OrganizationBoundary>
          <Component {...pageProps} />
        </OrganizationBoundary>
      </AuthBootstrap>
    </Provider>
  );
}
