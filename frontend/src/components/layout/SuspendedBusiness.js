import Button from '../common/Button';
import PageHeader from '../common/PageHeader';

// Shown in place of every page while the chosen business is suspended. The sidebar stays, so another business can be opened.
export default function SuspendedBusiness({ name, onCheck, isChecking }) {
  return (
    <div id="business-suspended" role="status">
      <PageHeader title={`${name} is suspended`} description="Its content and settings are safe, but it can’t be used, and scheduled posts won’t go out. Please contact support. You can still open your other businesses from the menu." />
      <Button type="button" onClick={onCheck} isLoading={isChecking}>Check again</Button>
    </div>
  );
}
