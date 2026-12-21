import { Link } from 'react-router';
import { PageHeader, linkClass } from '@ui';
import { AREAS } from '../../../app/areas';
import { useAuth } from '../../auth/auth-provider';
import { BalanceCards } from '../../leave/components/balance-cards';
import { TodayCard } from '../components/today-card';

/** /me: the Manager and Employee landing page (app-flow.md §1.1): today, then this year's leave balance. */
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
        <BalanceCards />
        <div className="flex flex-wrap gap-4">
          <Link to={AREAS.myAttendance.path} className={linkClass}>
            See my attendance
          </Link>
          <Link to={AREAS.myLeave.path} className={linkClass}>
            Apply for leave
          </Link>
        </div>
      </div>
    </>
  );
}
