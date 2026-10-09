import { useGetHomeSummaryQuery } from '../store/api/homeDashboardApi';
import { useGetSocialAccountsQuery } from '../store/api/socialAccountApi';
import { useGetMetaAdAccountsQuery } from '../store/api/metaAdsApi';
import { useGetGoogleAdAccountsQuery } from '../store/api/googleAdsApi';
import { attentionItems, attentionHeadline } from '../utils/home';

// The one list of everything waiting on the person: approvals, drafts to review, optimization actions, unusual changes in ads, inbox, and connections that stopped
// working. Home's "Needs your attention" block and the bell in the app shell both read it here, so they can never disagree. Same four existing requests, same cache.
// A connection list that failed to load must not hide the queue: it is simply left out.
export default function useNeedsAttention(organizationId, options = {}) {
  const skip = { skip: !organizationId };
  const summary = useGetHomeSummaryQuery(organizationId, { ...skip, ...(options.polling ? { pollingInterval: options.polling } : {}) });
  const social = useGetSocialAccountsQuery(organizationId, skip);
  const meta = useGetMetaAdAccountsQuery(organizationId, skip);
  const google = useGetGoogleAdAccountsQuery(organizationId, skip);
  const items = attentionItems(summary.data?.summary?.needsAttention, {
    social: social.data?.accounts || [], meta: meta.data?.adAccounts || [], google: google.data?.adAccounts || [],
  });
  return { items, count: items.length, headline: attentionHeadline(items), state: summary, isLoading: summary.isLoading, isError: summary.isError && !summary.isLoading, refetch: summary.refetch };
}
