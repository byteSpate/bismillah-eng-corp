import { PageHeader, Tabs, TabsList, TabsPanel, TabsTab } from '@ui';
import { PayrollSettings } from '../components/payroll-settings';
import { RunsTable } from '../components/runs-table';
import { StructuresTable } from '../components/structures-table';

/** Payroll (Admin only, FR-B6): months, salaries and the absence rule. */
export function PayrollPage() {
  return (
    <>
      <PageHeader title="Payroll" description="Only Admin sees this. Nobody is notified at any step." />
      <Tabs defaultValue="months">
        <TabsList>
          <TabsTab value="months">Months</TabsTab>
          <TabsTab value="salaries">Salaries</TabsTab>
          <TabsTab value="settings">Settings</TabsTab>
        </TabsList>
        <TabsPanel value="months">
          <RunsTable />
        </TabsPanel>
        <TabsPanel value="salaries">
          <StructuresTable />
        </TabsPanel>
        <TabsPanel value="settings">
          <PayrollSettings />
        </TabsPanel>
      </Tabs>
    </>
  );
}
