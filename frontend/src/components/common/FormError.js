export default function FormError({ message }) {
  if (!message) return null;

  return (
    <div className="rounded-lg border border-danger-50 bg-danger-50 px-3.5 py-2.5 text-sm text-danger-700">
      {message}
    </div>
  );
}
