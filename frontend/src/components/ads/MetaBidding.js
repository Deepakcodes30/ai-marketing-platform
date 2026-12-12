import { useState } from 'react';
import FormError from '../common/FormError';
import { useUpdateDraftBiddingMutation, useUpdateDraftCardLinksMutation } from '../../store/api/campaignBuilderApi';
import { checkLink, shownLink, productLinks, safeHref } from '../../utils/destinationLink';
import {
  STRATEGIES, WINDOWS, WINDOW_ORDER, LANGUAGES, MAX_LANGUAGES, strategiesFor, hasConversionGoal, checkBidding, summaryLine, SOURCE_LABELS, checkCardLinks, CARD_SOURCE_LABELS,
} from '../../utils/metaBidding';

const field = 'rounded-lg border border-gray-200 px-3 py-2 text-sm';
const serverMessage = (error) => error?.data?.error?.message || error?.data?.message || null;

// How a Meta campaign bids, and for how long a purchase is credited to an ad, and which languages the ads are for. The platform proposes (the AI says what to aim for, the
// numbers come from the account's own results) and always says why; while the draft can still change, the person can override any of it.
export function MetaBiddingPanel({ draft, organizationId, canChange }) {
  const [save, { isLoading, error }] = useUpdateDraftBiddingMutation();
  const [editing, setEditing] = useState(false);
  const [strategy, setStrategy] = useState('HIGHEST_VOLUME');
  const [amount, setAmount] = useState('');
  const [floor, setFloor] = useState('');
  const [win, setWin] = useState('DEFAULT');
  const [langs, setLangs] = useState([]);
  const editable = draft.status === 'draft' && canChange;
  const options = strategiesFor(draft.objective);
  const converts = hasConversionGoal(draft.objective);
  const special = draft.specialAdCategory && draft.specialAdCategory !== 'NONE';
  const reason = draft.biddingReason || null;
  const savedLangs = (draft.languages || []).map((l) => l.name);
  const problem = editing ? checkBidding({ strategy, amount, floor, currency: draft.currency }) : '';

  const start = () => {
    setStrategy(STRATEGIES[draft.bidStrategy] ? draft.bidStrategy : 'HIGHEST_VOLUME');
    setAmount(draft.bidAmount != null ? String(Number(draft.bidAmount)) : '');
    setFloor(draft.roasFloor != null ? String(Number(draft.roasFloor)) : '');
    setWin(draft.attributionWindow || 'DEFAULT');
    setLangs(savedLangs);
    setEditing(true);
  };
  const toggle = (name) => setLangs((cur) => (cur.includes(name) ? cur.filter((n) => n !== name) : cur.length >= MAX_LANGUAGES ? cur : [...cur, name]));
  const submit = async () => {
    const body = { bidStrategy: strategy };
    if (strategy === 'COST_TARGET' || strategy === 'BID_CAP') body.bidAmount = Number(amount);
    if (strategy === 'RETURN_TARGET') body.roasFloor = Number(floor);
    if (converts) body.attributionWindow = win;
    if (!special) body.languages = langs;
    const r = await save({ organizationId, draftId: draft.id, ...body });
    if (!r || !r.error) setEditing(false);
  };

  return (
    <div data-bidding className="mt-3 rounded-xl border border-gray-100 bg-gray-50 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium text-ink-900">How this campaign bids</p>
        {reason && reason.source && <span data-bidding-source className="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] text-primary-700">{SOURCE_LABELS[reason.source] || reason.source}</span>}
        {editable && !editing && <button type="button" onClick={start} data-bidding-edit className="ml-auto font-medium text-primary-600 hover:underline">Change</button>}
      </div>
      {!editing && (
        <div className="mt-1 text-gray-600">
          <p data-bidding-summary className="font-medium text-ink-900">{summaryLine(draft)}</p>
          {reason && Array.isArray(reason.lines) && reason.lines.map((line, i) => <p key={i} data-bidding-reason className="mt-0.5">{line}</p>)}
          {reason && reason.aiWhy && <p data-bidding-ai className="mt-0.5 text-gray-500">The AI said: {reason.aiWhy}</p>}
          {converts && <p data-bidding-window className="mt-0.5">Purchases and sign-ups are credited to an ad: {(WINDOWS[draft.attributionWindow || 'DEFAULT'] || WINDOWS.DEFAULT).label.toLowerCase()}.</p>}
          <p data-bidding-languages className="mt-0.5">{savedLangs.length ? `Shown to people who speak ${savedLangs.join(', ')}.` : 'Shown regardless of language.'}</p>
        </div>
      )}
      {editing && (
        <div data-bidding-form className="mt-2 flex flex-col gap-3">
          <fieldset>
            <legend className="font-medium text-ink-900">Bid for</legend>
            <div className="mt-1 flex flex-col gap-1.5">
              {options.map((k) => (
                <label key={k} className="flex items-start gap-2">
                  <input type="radio" name={`bid-${draft.id}`} value={k} checked={strategy === k} onChange={() => setStrategy(k)} data-bidding-strategy={k} className="mt-0.5" />
                  <span><span className="font-medium text-ink-900">{STRATEGIES[k].label}</span> <span className="text-gray-500">{STRATEGIES[k].help}</span></span>
                </label>
              ))}
            </div>
            {!options.includes('COST_TARGET') && <p className="mt-1 text-gray-500">This kind of campaign has one way to bid.</p>}
          </fieldset>
          {(strategy === 'COST_TARGET' || strategy === 'BID_CAP') && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-ink-900">{strategy === 'COST_TARGET' ? 'Cost per result you are aiming for' : 'Most you would bid'}{draft.currency ? ` (${draft.currency})` : ''}</span>
              <input type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-bidding-amount className={`w-40 ${field}`} />
            </label>
          )}
          {strategy === 'RETURN_TARGET' && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-ink-900">Return you want (2 means every 1 spent brings back 2)</span>
              <input type="number" min="0.1" max="100" step="0.1" inputMode="decimal" value={floor} onChange={(e) => setFloor(e.target.value)} data-bidding-floor className={`w-40 ${field}`} />
            </label>
          )}
          {converts && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-ink-900">Credit a purchase or sign-up to an ad</span>
              <select value={win} onChange={(e) => setWin(e.target.value)} data-bidding-window-select className={`max-w-sm ${field}`}>
                {WINDOW_ORDER.map((k) => <option key={k} value={k}>{WINDOWS[k].label}</option>)}
              </select>
              <span className="text-gray-500">{WINDOWS[win].help}</span>
            </label>
          )}
          <fieldset>
            <legend className="font-medium text-ink-900">Show the ads to people who speak <span className="font-normal text-gray-500">(up to {MAX_LANGUAGES}; none chosen means everyone)</span></legend>
            {special
              ? <p className="mt-1 text-gray-500">Meta does not allow language targeting for ads in a Special Ad Category.</p>
              : (
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  {LANGUAGES.map((name) => (
                    <label key={name} className="flex items-center gap-1.5">
                      <input type="checkbox" checked={langs.includes(name)} onChange={() => toggle(name)} disabled={!langs.includes(name) && langs.length >= MAX_LANGUAGES} data-bidding-language={name} />
                      {name}
                    </label>
                  ))}
                </div>
              )}
          </fieldset>
          {problem && <p data-bidding-problem className="text-danger-500">{problem}</p>}
          <FormError message={serverMessage(error)} />
          <div className="flex items-center gap-3">
            <button type="button" onClick={submit} disabled={isLoading || !!problem} data-bidding-save className="rounded-lg bg-primary-600 px-3 py-1.5 font-medium text-white disabled:opacity-50">{isLoading ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={() => setEditing(false)} data-bidding-cancel className="text-gray-400 hover:text-gray-600">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Where each card of a carousel ad leads. A card with no page of its own goes to the ad's link.
export function CardLinks({ ad, organizationId, editable, website, products }) {
  const [save, { isLoading, error }] = useUpdateDraftCardLinksMutation();
  const [editing, setEditing] = useState(false);
  const [texts, setTexts] = useState([]);
  const cards = Array.isArray(ad.cards) ? ad.cards : [];
  if (ad.creativeSourceType !== 'carousel' || cards.length < 2) return null;
  const adLink = ad.destinationUrl || website || null;
  const found = checkCardLinks(texts, checkLink);
  const start = () => { setTexts(cards.map((c) => c.link || '')); setEditing(true); };
  const submit = async () => {
    const r = await save({ organizationId, adId: ad.id, links: texts.map((t) => checkLink(t).url || '') });
    if (!r || !r.error) setEditing(false);
  };
  const listId = `card-links-${ad.id}`;
  return (
    <div data-card-links={ad.id} className="mt-2 text-xs">
      <p className="flex items-center gap-2 text-gray-500">
        <span>Where each card leads</span>
        {editable && !editing && <button type="button" onClick={start} data-card-links-edit className="font-medium text-primary-600 hover:underline">Change</button>}
      </p>
      {!editing && (
        <ul className="mt-1 flex flex-col gap-1">
          {cards.map((c, i) => (
            <li key={i} data-card-link={i} className="flex flex-wrap items-baseline gap-x-2 text-gray-600">
              <span className="font-medium text-ink-900">{i + 1}. {c.heading || `Card ${i + 1}`}</span>
              <span>→</span>
              {c.link
                ? <a href={safeHref(c.link)} target="_blank" rel="noreferrer noopener" className="break-all underline decoration-gray-300" data-card-link-url>{shownLink(c.link)}</a>
                : <span data-card-link-default className="text-gray-400">{adLink ? `the ad's link (${shownLink(adLink)})` : 'the ad\'s link'}</span>}
              {c.source && <span data-card-link-source className="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] text-primary-700">{CARD_SOURCE_LABELS[c.source] || c.source}</span>}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <div data-card-links-form className="mt-1 rounded-lg bg-gray-50 p-2">
          {cards.map((c, i) => (
            <label key={i} className="mb-2 flex flex-col gap-1">
              <span className="font-medium text-ink-900">{i + 1}. {c.heading || `Card ${i + 1}`}</span>
              <input type="text" inputMode="url" autoComplete="off" list={listId} value={texts[i] || ''} onChange={(e) => setTexts((cur) => cur.map((t, j) => (j === i ? e.target.value : t)))}
                placeholder={adLink ? `Leave empty to use ${shownLink(adLink)}` : 'https://yourshop.com/products/this-product'} data-card-link-input={i} className={`w-full ${field}`} />
            </label>
          ))}
          {productLinks(products).length > 0 && <datalist id={listId}>{productLinks(products).map((l) => <option key={l.url} value={l.url}>{l.name}</option>)}</datalist>}
          {found.problem && <p data-card-links-problem className="text-danger-500">{found.problem}</p>}
          <FormError message={serverMessage(error)} />
          <div className="mt-1 flex items-center gap-3">
            <button type="button" onClick={submit} disabled={isLoading || !!found.problem} data-card-links-save className="rounded-lg bg-primary-600 px-3 py-1.5 font-medium text-white disabled:opacity-50">{isLoading ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={() => setEditing(false)} data-card-links-cancel className="text-gray-400 hover:text-gray-600">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
