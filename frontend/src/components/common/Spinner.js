export default function Spinner() {
  return (
    <div
      className="h-8 w-8 animate-spin rounded-full border-2 border-primary-200 border-t-primary-600"
      role="status"
      aria-label="Loading"
    />
  );
}
