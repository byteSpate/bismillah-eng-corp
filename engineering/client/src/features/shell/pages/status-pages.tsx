import { RiCompass3Line, RiLockLine } from '@remixicon/react';
import { Link } from 'react-router';
import { EmptyState, buttonVariants } from '@ui';

export function ForbiddenPage() {
  return (
    <EmptyState
      icon={<RiLockLine size={32} />}
      title="You don't have access to this page"
      message="Ask an Admin if you need it for your work."
      action={
        <Link to="/" className={buttonVariants({ variant: 'outline' })}>
          Go to my home page
        </Link>
      }
    />
  );
}

export function NotFoundPage() {
  return (
    <EmptyState
      icon={<RiCompass3Line size={32} />}
      title="Page not found"
      message="The link may be old, or the page was moved."
      action={
        <Link to="/" className={buttonVariants({ variant: 'outline' })}>
          Go to my home page
        </Link>
      }
    />
  );
}
