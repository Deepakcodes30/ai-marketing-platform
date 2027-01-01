import PageHeader from '../common/PageHeader';
import AdminShell from './AdminShell';
import { sectionByKey } from '../../utils/admin';

// A section that is not built yet says so, and says what will be here. No sample numbers and no buttons that do nothing.
export default function ComingLater({ section, today }) {
  const s = sectionByKey(section);
  return (
    <AdminShell section={section}>
      {() => (
        <>
          <PageHeader title={s.label} />
          <div data-coming-later className="rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-sm text-gray-600">
            <p className="font-medium text-ink-900">Not built yet (Phase {s.phase}).</p>
            <p className="mt-2">{s.will}</p>
            {today && <p className="mt-2">{today}</p>}
          </div>
        </>
      )}
    </AdminShell>
  );
}
