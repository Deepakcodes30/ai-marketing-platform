import { useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import AdminShell from '../../components/admin/AdminShell';
import AdminTabs from '../../components/admin/AdminTabs';
import { People, Businesses, Person, Business } from '../../components/admin/Customers';
import { CUSTOMER_TABS, seesPeople } from '../../utils/adminCustomers';

function Customers({ admin }) {
  const people = seesPeople(admin.permissions);
  const [tab, setTab] = useState(people ? 'people' : 'businesses');
  const [open, setOpen] = useState(null); // { kind: 'person' | 'business', id }
  const back = () => setOpen(null);
  const person = (id) => { setTab('people'); setOpen({ kind: 'person', id }); };
  const business = (id) => { setTab('businesses'); setOpen({ kind: 'business', id }); };
  return (
    <>
      <PageHeader title="Users & Businesses" description={people ? 'Find a person or a business, suspend or restore it, and give free access.' : 'Find a business and see where it stands. Names and email addresses are not shown to your role.'} />
      {people && <AdminTabs label="Users & Businesses" tabs={CUSTOMER_TABS} value={tab} onChange={(key) => { setTab(key); back(); }} />}
      {open?.kind === 'person' && <Person key={open.id} id={open.id} permissions={admin.permissions} onBack={back} onBusiness={business} />}
      {open?.kind === 'business' && <Business key={open.id} id={open.id} permissions={admin.permissions} onBack={back} onPerson={person} />}
      {!open && (tab === 'people' ? <People onOpen={person} /> : <Businesses onOpen={business} named={people} />)}
    </>
  );
}

export default function AdminCustomersPage() {
  return <AdminShell section="customers">{(admin) => <Customers admin={admin} />}</AdminShell>;
}
