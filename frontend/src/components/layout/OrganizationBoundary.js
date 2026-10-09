import { Fragment } from 'react';
import { useSelector } from 'react-redux';

// Everything inside is rebuilt from scratch when the active business changes. A query hook keeps returning "the last data it had" while the
// answer for its new arguments loads, so without this a page that stays mounted through a switch (Home does) would show the old business's
// numbers until the new ones arrived, or for good if the new request failed.
export default function OrganizationBoundary({ children }) {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  return <Fragment key={organizationId ?? 'none'}>{children}</Fragment>;
}
