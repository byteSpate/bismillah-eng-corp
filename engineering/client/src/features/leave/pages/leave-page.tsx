import { PageHeader, Tabs, TabsList, TabsPanel, TabsTab } from '@ui';
import { LeaveCalendar } from '../components/leave-calendar';
import { RequestsTable } from '../components/requests-table';

function LeaveTabs() {
  return (
    <Tabs defaultValue="requests">
      <TabsList>
        <TabsTab value="requests">Requests</TabsTab>
        <TabsTab value="calendar">Calendar</TabsTab>
      </TabsList>
      <TabsPanel value="requests">
        <RequestsTable />
      </TabsPanel>
      <TabsPanel value="calendar">
        <LeaveCalendar />
      </TabsPanel>
    </Tabs>
  );
}

/** HR → Leave (Admin): everyone's requests and the calendar (FR-B5-04). */
export function LeavePage() {
  return (
    <>
      <PageHeader title="Leave" description="Approve, reject or cancel leave, and see who is away." />
      <LeaveTabs />
    </>
  );
}

/** Team → Leave approvals (Manager): the team's requests; their own go to Admin. */
export function TeamLeavePage() {
  return (
    <>
      <PageHeader title="Leave approvals" description="Your team's leave. Your own requests go to Admin." />
      <LeaveTabs />
    </>
  );
}
