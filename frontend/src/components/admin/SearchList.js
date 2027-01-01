import { useState } from 'react';
import TextField from '../common/TextField';
import Button from '../common/Button';
import { Skeleton, ErrorState } from '../common/states';

const LINK = 'text-sm font-medium text-primary-600 hover:underline disabled:opacity-50';

// A searchable list read one page at a time. `useList({ search, before, ...filter })` gives { items, nextBefore }; `choices` is an optional drop-down.
export default function SearchList({ id, label, placeholder, useList, choices, empty, children }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState({ search: '', filter: '' });
  const [pages, setPages] = useState([null]); // the "before" id of each page opened so far
  const { data, error, isFetching, refetch } = useList({ search: query.search, before: pages[pages.length - 1], ...(choices ? { [choices.key]: query.filter } : {}) });
  const ask = (next) => { setPages([null]); setQuery((q) => ({ ...q, ...next })); };
  return (
    <div className="flex flex-col gap-4">
      <form id={`${id}-search`} role="search" onSubmit={(e) => { e.preventDefault(); ask({ search: text.trim() }); }} className="flex flex-wrap items-end gap-3">
        <div className="min-w-[200px] flex-1"><TextField id={`${id}-q`} label={label} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} maxLength={100} /></div>
        {choices && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-filter`} className="text-sm font-medium text-gray-700">{choices.label}</label>
            <select id={`${id}-filter`} value={query.filter} onChange={(e) => ask({ filter: e.target.value })} className="rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-ink-900">
              <option value="">{choices.all}</option>
              {Object.entries(choices.options).map(([value, words]) => <option key={value} value={value}>{words}</option>)}
            </select>
          </div>
        )}
        <Button type="submit">Search</Button>
      </form>
      {error ? <ErrorState error={error} onRetry={refetch} /> : !data ? <Skeleton lines={5} /> : !data.items.length ? <p className="text-sm text-gray-500">{empty}</p> : (
        <ul id={`${id}-list`} aria-busy={isFetching} className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">{data.items.map(children)}</ul>
      )}
      {data && (pages.length > 1 || data.nextBefore) && (
        <div className="flex gap-4">
          {pages.length > 1 && <button type="button" disabled={isFetching} onClick={() => setPages(pages.slice(0, -1))} className={LINK}>Newer</button>}
          {data.nextBefore && <button type="button" disabled={isFetching} onClick={() => setPages([...pages, data.nextBefore])} className={LINK}>Older</button>}
        </div>
      )}
    </div>
  );
}
