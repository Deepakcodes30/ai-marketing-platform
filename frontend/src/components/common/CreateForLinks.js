import Link from 'next/link';
import { CREATE_KINDS, createFromHref } from '../../utils/createFrom';

// "Create: Post · Carousel · Video" for one product, audience or pillar. Each is a plain link to the Create form with that item already chosen.
export default function CreateForLinks({ productId, personaId, pillarId, label = 'Create', className = '' }) {
  return (
    <p data-create-for className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${className}`}>
      <span className="font-medium text-gray-500">{label}:</span>
      {CREATE_KINDS.map((k) => (
        <Link key={k.type} href={createFromHref(k.type, { productId, personaId, pillarId })} data-create-kind={k.type} className="font-medium text-primary-600 hover:underline">{k.label}</Link>
      ))}
    </p>
  );
}
