import { useState } from 'react';
import { PageHeader, Tabs, TabsList, TabsPanel, TabsTab } from '@ui';
import { AttendanceBoard } from '../components/attendance-board';
import { MonthReport } from '../components/month-report';

/**
 * HR → Attendance (Admin: everyone, correct with a reason) and Team → Attendance (Manager: the team,
 * approve or reject). The same page; the server decides who is on it.
 */
export function AttendancePage({ team = false }: { team?: boolean }) {
  const [tab, setTab] = useState<'daily' | 'month'>('daily');
  return (
    <>
      <PageHeader
        title={team ? 'Team attendance' : 'Attendance'}
        description={
          team
            ? 'Approve your team’s check-ins. Your own go to Admin.'
            : 'Everyone’s day. Correct a time or status with a reason.'
        }
      />
      <Tabs value={tab} onValueChange={(v: 'daily' | 'month') => setTab(v)}>
        <TabsList className="mb-4">
          <TabsTab value="daily">Daily</TabsTab>
          <TabsTab value="month">Month report</TabsTab>
        </TabsList>
        <TabsPanel value="daily">
          <AttendanceBoard />
        </TabsPanel>
        <TabsPanel value="month">
          <MonthReport />
        </TabsPanel>
      </Tabs>
    </>
  );
}

export function TeamAttendancePage() {
  return <AttendancePage team />;
}
