import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original "Your businesses" page. Listing, switching and creating businesses now all live on Settings > Workspace (see constants/legacyRoutes.js).
export default function WorkspaceRedirect() {
  return <LegacyRedirect from="/workspace" />;
}
