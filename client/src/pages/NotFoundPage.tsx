import { Link } from 'react-router';
import { EmptyState } from '../components/ui/EmptyState';

export function NotFoundPage() {
  return (
    <EmptyState icon="🤷" title="Page not found" action={<Link className="font-semibold text-brand-800 hover:underline" to="/">Go to dashboard</Link>}>
      The page you are looking for does not exist.
    </EmptyState>
  );
}
