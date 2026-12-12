import { useState } from 'react';
import FormError from '../common/FormError';
import { checkLink, shownLink, whereItGoes, productLinks, isOtherSite, safeHref } from '../../utils/destinationLink';

const input = 'w-full rounded-lg border border-gray-200 px-3 py-2 text-sm';

// A link box for a generate form: the page every ad in the campaign sends people to. Blank = the business website. Suggests the person's own product pages as they type.
export function DestinationLinkField({ id = 'destinationUrl', value, onChange, products, fallbackSite, label = 'Where should these ads send people?', optional = true, help }) {
  const { problem } = checkLink(value);
  const links = productLinks(products);
  return (
    <div className="w-full max-w-xl">
      <label htmlFor={id} className="text-sm font-medium text-ink-900">{label}{optional && <span className="ml-1 text-xs font-normal text-gray-400">(optional)</span>}</label>
      <input id={id} type="text" inputMode="url" autoComplete="off" list={`${id}-products`} className={`mt-1 ${input}`} value={value} onChange={(e) => onChange(e.target.value)}
        placeholder={fallbackSite ? `Leave empty to use ${shownLink(fallbackSite)}` : 'https://yourshop.com/products/your-product'} aria-invalid={!!problem} aria-describedby={`${id}-help`} />
      {links.length > 0 && <datalist id={`${id}-products`}>{links.map((l) => <option key={l.url} value={l.url}>{l.name}</option>)}</datalist>}
      {problem
        ? <p id={`${id}-help`} data-link-problem className="mt-1 text-xs text-danger-500">{problem}</p>
        : <p id={`${id}-help`} className="mt-1 text-xs text-gray-500">{help || 'The page people land on after tapping the ad. Use the page for the product you are advertising; you can give each ad its own link after the draft is made.'}</p>}
    </div>
  );
}

// One ad's destination in a draft: where it goes now, and (while the draft can still change) a way to change it. `onSave(link)` gets the cleaned link, or '' to go back to the default.
export function AdLinkEditor({ current, fallback, fallbackLabel = 'your business website', editable, onSave, saving, error, products, testId, resetLabel }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const where = whereItGoes(current, fallback);
  const { problem } = checkLink(text);
  const start = () => { setText(current || ''); setEditing(true); };
  const save = async (value) => { const r = await onSave(value); if (!r || !r.error) setEditing(false); };
  return (
    <div data-ad-link={testId} className="mt-2 text-xs">
      <p className="text-gray-500">
        Sends people to{' '}
        {where.url
          ? <a href={safeHref(where.url)} target="_blank" rel="noreferrer noopener" className="break-all font-medium text-ink-900 underline decoration-gray-300" data-ad-link-url>{where.text}</a>
          : <span data-ad-link-missing className="font-medium text-danger-500">nowhere yet - add a link</span>}
        {where.url && !where.own && <span className="text-gray-400"> ({fallbackLabel})</span>}
        {where.own && isOtherSite(where.url, fallback) && <span className="text-gray-400"> (a different site from your website)</span>}
        {editable && !editing && <button type="button" onClick={start} data-ad-link-change className="ml-2 font-medium text-primary-600 hover:underline">Change link</button>}
      </p>
      {editable && editing && (
        <div className="mt-1 rounded-lg bg-gray-50 p-2">
          <input aria-label="Destination link" data-ad-link-input type="text" inputMode="url" autoComplete="off" list={`links-${testId}`} className={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="https://yourshop.com/products/your-product" />
          {productLinks(products).length > 0 && <datalist id={`links-${testId}`}>{productLinks(products).map((l) => <option key={l.url} value={l.url}>{l.name}</option>)}</datalist>}
          {problem && <p data-link-problem className="mt-1 text-danger-500">{problem}</p>}
          <FormError message={error} />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" data-ad-link-save disabled={saving || !!problem || (!text.trim() && !fallback)} onClick={() => save(checkLink(text).url || '')} className="rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-700 disabled:opacity-50">{saving ? 'Saving…' : 'Save link'}</button>
            {fallback && current && <button type="button" data-ad-link-reset disabled={saving} onClick={() => save('')} className="font-medium text-primary-600 hover:underline">{resetLabel || `Use ${fallbackLabel}`}</button>}
            <button type="button" onClick={() => setEditing(false)} className="text-gray-400 hover:text-gray-600">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
