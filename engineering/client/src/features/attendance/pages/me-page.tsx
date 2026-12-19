import { Link } from 'react-router';
import { PageHeader, linkClass } from '@ui';
import { AREAS } from '../../../app/areas';
import { useAuth } from '../../auth/auth-provider';
import { TodayCard } from '../components/today-card';

/** /me: the Manager and Employee landing page (app-flow.md §1.1). Leave balances come with leave. */
export function MePage() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader
        title={user ? `Hello, ${user.name}` : 'Me'}
        description="Check in when you arrive and check out when you leave."
      />
      <div className="flex flex-col gap-4">
        <TodayCard />
        <Link to={AREAS.myAttendance.path} className={linkClass}>
          See my attendance
        </Link>
      </div>
    </>
  );
}
