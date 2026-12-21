import { RiAddLine } from '@remixicon/react';
import { useState } from 'react';
import { Button, PageHeader } from '@ui';
import { useAuth } from '../../auth/auth-provider';
import { ApplyDialog } from '../components/apply-dialog';
import { BalanceCards } from '../components/balance-cards';
import { RequestsTable } from '../components/requests-table';

/** Me → Leave (app-flow.md §6.4): balances, apply, and their own requests. */
export function MyLeavePage() {
  const { user } = useAuth();
  const [applying, setApplying] = useState(false);
  const linked = Boolean(user?.employeeId);
  return (
    <>
      <PageHeader
        title="My leave"
        description={
          linked
            ? 'Your balance this year and your requests.'
            : "Your login isn't linked to an employee yet; ask Admin."
        }
        actions={
          linked ? (
            <Button onClick={() => setApplying(true)}>
              <RiAddLine size={16} /> Apply for leave
            </Button>
          ) : null
        }
      />
      <div className="flex flex-col gap-6">
        <BalanceCards />
        <RequestsTable mine />
      </div>
      {applying ? <ApplyDialog onClose={() => setApplying(false)} /> : null}
    </>
  );
}
