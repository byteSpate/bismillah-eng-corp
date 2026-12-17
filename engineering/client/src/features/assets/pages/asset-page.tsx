import { RiArrowGoBackLine, RiEditLine, RiMore2Line, RiUserSharedLine } from '@remixicon/react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { ASSET_TYPE_LABELS } from '@shared/enums';
import type { AssetView } from '@shared/schemas/assets';
import {
  Button,
  ConfirmDialog,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Facts,
  PageHeader,
  Skeleton,
  StatusBadge,
  toast,
  type Column,
} from '@ui';
import { showError } from '../../../lib/errors';
import { AssetFormDialog } from '../components/asset-form-dialog';
import { AssignDialog, ReturnDialog } from '../components/assign-dialogs';
import { useAsset, useSaveAsset } from '../queries';

type Entry = AssetView['history'][number];
type SetTo = 'IN_STORE' | 'IN_REPAIR' | 'SOLD' | 'LOST';
const SET_LABEL: Record<SetTo, string> = { IN_STORE: 'Mark in store', IN_REPAIR: 'Mark in repair', SOLD: 'Mark sold', LOST: 'Mark lost' };

const HISTORY: Column<Entry>[] = [
  { key: 'employee', header: 'Held by', cell: (h) => `${h.employee.name} (${h.employee.code})` },
  { key: 'from', header: 'From', className: 'whitespace-nowrap tabular-nums', cell: (h) => formatBizDate(h.from) },
  { key: 'to', header: 'To', className: 'whitespace-nowrap tabular-nums', cell: (h) => (h.to ? formatBizDate(h.to) : 'Now') },
  { key: 'note', header: 'Note', cell: (h) => h.note ?? '—' },
];

/** One asset: who has it, its full holder history, and give / take back / mark sold or lost (FR-B3-02, FR-B3-04). */
export function AssetPage() {
  const id = useParams().id ?? '';
  const asset = useAsset(id);
  const save = useSaveAsset();
  const [open, setOpen] = useState<'edit' | 'assign' | 'return' | null>(null);
  const [setTo, setSetTo] = useState<SetTo | null>(null);
  const a = asset.data;
  if (!a) return <Skeleton className="h-64 w-full" />;
  const close = () => setOpen(null);
  const statusChoices = (['IN_STORE', 'IN_REPAIR', 'SOLD', 'LOST'] as const).filter((s) => s !== a.status);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={a.name}
        meta={
          <>
            <span className="font-mono text-xs text-muted-foreground">{a.tagNo}</span>
            <StatusBadge status={a.status} />
          </>
        }
        actions={
          <>
            {a.status === 'IN_USE' ? (
              <Button onClick={() => setOpen('return')}>
                <RiArrowGoBackLine size={18} />
                Take back
              </Button>
            ) : null}
            {a.status === 'IN_STORE' ? (
              <Button onClick={() => setOpen('assign')}>
                <RiUserSharedLine size={18} />
                Give to someone
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => setOpen('edit')}>
              <RiEditLine size={18} />
              Edit
            </Button>
            {a.status !== 'IN_USE' ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="outline" size="icon" aria-label="More actions">
                      <RiMore2Line size={16} />
                    </Button>
                  }
                />
                <DropdownMenuContent>
                  {statusChoices.map((s) => (
                    <DropdownMenuItem key={s} onClick={() => setSetTo(s)}>
                      {SET_LABEL[s]}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      />
      <Facts
        items={[
          { label: 'Type', value: ASSET_TYPE_LABELS[a.type] },
          { label: 'Serial number', value: a.serialNo ?? '—' },
          { label: 'With', value: a.holder ? `${a.holder.name} (${a.holder.code})` : '—' },
          { label: 'Since', value: a.heldSince ? formatBizDate(a.heldSince) : '—' },
        ]}
      />
      {a.notes ? <p className="text-sm text-muted-foreground">{a.notes}</p> : null}
      <section className="flex flex-col gap-4">
        <h2 className="text-base font-semibold">Who has had it</h2>
        <DataTable
          columns={HISTORY}
          rows={a.history}
          rowKey={(h) => `${h.employee.id}-${h.from}`}
          empty={<EmptyState title="Nobody yet" message="It has stayed in the store since it was added." />}
        />
      </section>

      {open === 'edit' ? <AssetFormDialog asset={a} onClose={close} /> : null}
      {open === 'assign' ? <AssignDialog asset={a} onClose={close} /> : null}
      {open === 'return' ? <ReturnDialog asset={a} onClose={close} /> : null}
      <ConfirmDialog
        open={setTo !== null}
        onOpenChange={(isOpen) => !isOpen && setSetTo(null)}
        title={setTo ? `${SET_LABEL[setTo]}?` : ''}
        description={setTo === 'SOLD' || setTo === 'LOST' ? 'It stays on the list with its history. You can change it back later.' : undefined}
        confirmLabel={setTo ? SET_LABEL[setTo] : 'Save'}
        destructive={setTo === 'SOLD' || setTo === 'LOST'}
        pending={save.isPending}
        onConfirm={() => {
          if (!setTo) return;
          save.mutate(
            { id: a.id, input: { status: setTo } },
            {
              onSuccess: () => {
                setSetTo(null);
                toast.success('Asset saved');
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </div>
  );
}
