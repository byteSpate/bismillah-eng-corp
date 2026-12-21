import { PageHeader } from '@ui';
import { MyDaysTable } from '../components/my-days-table';
import { TodayCard } from '../components/today-card';

/** Me → Attendance: today, then the month. Staff can't change their own times (FR-B4-04). */
export function MyAttendancePage() {
  return (
    <>
      <PageHeader title="My attendance" description="Your days. Ask Admin if a time is wrong." />
      <div className="flex flex-col gap-6">
        <TodayCard />
        <MyDaysTable />
      </div>
    </>
  );
}
