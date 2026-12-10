// The Library tabs open with the Create form, and what was made before is listed under it. This one line says how much is there and jumps to it, so a link that
// means "go and look at my posts" (awaiting approval, edit this post) is never a long scroll away from what it promised.
export default function JumpToList({ href, label, count, note }) {
  if (!count) return null;
  return (
    <p data-jump-to-list className="mt-2 text-sm text-gray-500">
      <a href={href} className="font-medium text-primary-600 hover:underline">{label} ({count}) ↓</a>{note ? <span> · {note}</span> : null}
    </p>
  );
}
