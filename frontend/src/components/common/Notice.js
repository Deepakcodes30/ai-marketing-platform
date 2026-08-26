export default function Notice({ message }) {
  if (!message) return null;

  return (
    <div className="rounded-lg border border-primary-100 bg-primary-50 px-3.5 py-2.5 text-sm text-primary-700">
      {message}
    </div>
  );
}
