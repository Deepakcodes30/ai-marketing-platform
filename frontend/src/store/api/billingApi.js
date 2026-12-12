import { baseApi } from './baseApi';

// Billing: what is for sale, the business's billing details, buying (plan or credit pack) and invoices. Reading is open to every member; buying and
// editing details are owners-only (the server decides, and says so with a 403).
// The invoice PDF is fetched with the login (a plain link could not send it) and handed back as a temporary browser URL, which is a plain string, so
// it is safe to hold in the store.
const asBlobOrError = (r) => (r.ok ? r.blob() : r.text().then((t) => { try { return JSON.parse(t); } catch { return t; } }));

export const billingApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getBilling: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/billing`,
      providesTags: ['Billing'],
    }),
    saveBillingProfile: builder.mutation({
      query: ({ organizationId, ...body }) => ({ url: `/organizations/${organizationId}/billing/profile`, method: 'PUT', body }),
      invalidatesTags: ['Billing'],
    }),
    startCheckout: builder.mutation({
      query: ({ organizationId, ...body }) => ({ url: `/organizations/${organizationId}/billing/checkout`, method: 'POST', body }),
    }),
    confirmCheckout: builder.mutation({
      query: ({ organizationId, ...body }) => ({ url: `/organizations/${organizationId}/billing/confirm`, method: 'POST', body }),
      invalidatesTags: ['Billing', 'Credits', 'Organization'],
    }),
    getInvoices: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/billing/invoices`,
      providesTags: ['Billing'],
    }),
    downloadInvoice: builder.mutation({
      query: ({ organizationId, invoiceId, creditNoteId }) => ({ url: creditNoteId ? `/organizations/${organizationId}/billing/credit-notes/${creditNoteId}/pdf` : `/organizations/${organizationId}/billing/invoices/${invoiceId}/pdf`, responseHandler: asBlobOrError, cache: 'no-store' }),
      transformResponse: (blob) => ({ url: URL.createObjectURL(blob) }),
    }),
    // The same document as a web page, to read on screen. It is fetched with the login like the PDF; the page is plain text, so it is safe to hold in the store.
    viewInvoice: builder.mutation({
      query: ({ organizationId, invoiceId, creditNoteId }) => ({ url: creditNoteId ? `/organizations/${organizationId}/billing/credit-notes/${creditNoteId}/html` : `/organizations/${organizationId}/billing/invoices/${invoiceId}/html`, responseHandler: (r) => (r.ok ? r.text() : r.text().then((t) => { try { return JSON.parse(t); } catch { return t; } })), cache: 'no-store' }),
      transformResponse: (html) => ({ html: String(html) }),
    }),
  }),
});

export const {
  useGetBillingQuery, useSaveBillingProfileMutation, useStartCheckoutMutation, useConfirmCheckoutMutation, useGetInvoicesQuery, useDownloadInvoiceMutation, useViewInvoiceMutation,
} = billingApi;
