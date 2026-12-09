import { RiHistoryLine } from '@remixicon/react';
import type { AuditLogView } from '@shared/schemas/audit';
import { Badge, DataTable, EmptyState, PageHeader, Select, type Column, type SelectOption } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { useListParams } from '../../../lib/use-list-params';
import { useAuditLog } from '../queries';

const PAGE_SIZE = 50;
/** Entities that write audit entries so far; grows with each milestone. */
type EntityFilter = 'ALL' | 'User' | 'Setting';
const ENTITY_OPTIONS: SelectOption<EntityFilter>[] = [
  { value: 'ALL', label: 'Everything' },
  { value: 'User', label: 'Users and logins' },
  { value: 'Setting', label: 'Settings' },
];

function actionLabel(action: AuditLogView['action']): string {
  const words = action.toLowerCase().replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const columns: Column<AuditLogView>[] = [
  { key: 'when', header: 'When', cell: (e) => <span className="whitespace-nowrap tabular-nums">{formatDateTime(e.createdAt)}</span> },
  { key: 'action', header: 'Action', cell: (e) => <Badge>{actionLabel(e.action)}</Badge> },
  { key: 'entity', header: 'Record', cell: (e) => e.entity },
  {
    key: 'id',
    header: 'Record ID',
    cell: (e) => (e.entityId ? <span className="font-mono text-xs">{e.entityId}</span> : null),
  },
  { key: 'reason', header: 'Reason', cell: (e) => e.reason ?? <span className="text-muted-foreground">—</span> },
  { key: 'ip', header: 'IP', cell: (e) => <span className="font-mono text-xs">{e.ip ?? ''}</span> },
];

export function AuditLogPage() {
  const params = useListParams<'entity'>();
  const entity = ENTITY_OPTIONS.find((o) => o.value !== 'ALL' && o.value === params.get('entity'))?.value ?? 'ALL';
  const list = useAuditLog({ page: params.page, limit: PAGE_SIZE, entity: entity === 'ALL' ? undefined : entity });

  return (
    <>
      <PageHeader title="Audit log" description="Every login, change and void, newest first. Entries can't be edited." />
      <DataTable
        columns={columns}
        rows={list.data?.rows ?? []}
        rowKey={(e) => e.id}
        loading={list.isPending}
        toolbar={
          <Select
            aria-label="Filter by record type"
            className="w-48"
            value={entity}
            options={ENTITY_OPTIONS}
            onValueChange={(value) => params.update({ entity: value === 'ALL' ? undefined : value })}
          />
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={<EmptyState icon={<RiHistoryLine size={32} />} title="Nothing logged yet" />}
      />
    </>
  );
}
