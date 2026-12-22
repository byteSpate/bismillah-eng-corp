import { RiAddLine, RiPriceTag3Line } from '@remixicon/react';
import { useState } from 'react';
import type { CategoryView } from '@shared/schemas/expenses';
import {
  Badge,
  Button,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  toast,
  type Column,
} from '@ui';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { useAddCategory, useCategories, useUpdateCategory } from '../queries';

/** Add a category, or rename one (`editing`). */
function NameDialog({ editing, onClose }: { editing: CategoryView | null; onClose: () => void }) {
  const add = useAddCategory();
  const update = useUpdateCategory();
  const [name, setName] = useState(editing?.name ?? '');
  const [error, setError] = useState<string | undefined>();
  const pending = add.isPending || update.isPending;
  const options = {
    onSuccess: () => {
      toast.success(editing ? 'Category renamed' : `${name.trim()} added`);
      onClose();
    },
    onError: (err: unknown) => {
      if (err instanceof ApiError) setError(err.details.find((d) => d.path === 'name')?.message);
      showError(err);
    },
  };
  const submit = () => {
    if (!name.trim()) {
      setError('Enter a name');
      return;
    }
    if (editing) update.mutate({ id: editing.id, patch: { name: name.trim() } }, options);
    else add.mutate(name.trim(), options);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogTitle>{editing ? `Rename ${editing.name}` : 'New category'}</DialogTitle>
        <Field label="Name" htmlFor="cat-name" error={error}>
          <Input id="cat-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={pending} onClick={submit}>
            {pending ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Expenses → Categories: add, rename, switch off (a system category, none in Inventory today, stays as it is). */
export function CategoriesTable() {
  const categories = useCategories();
  const update = useUpdateCategory();
  const [dialog, setDialog] = useState<{ editing: CategoryView | null } | null>(null);
  const toggle = (c: CategoryView) =>
    update.mutate(
      { id: c.id, patch: { isActive: !c.isActive } },
      {
        onSuccess: () => toast.success(`${c.name} ${c.isActive ? 'switched off' : 'switched on'}`),
        onError: (err) => showError(err),
      },
    );
  const columns: Column<CategoryView>[] = [
    {
      key: 'name',
      header: 'Category',
      cell: (c) => (
        <span className="flex items-center gap-2">
          {c.name}
          {c.isSystem ? <Badge tone="neutral">System</Badge> : null}
          {c.isActive ? null : <Badge tone="neutral">Off</Badge>}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'w-56',
      cell: (c) =>
        c.isSystem ? (
          <span className="text-xs text-muted-foreground">System</span>
        ) : (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              aria-label={`Rename ${c.name}`}
              onClick={() => setDialog({ editing: c })}
            >
              Rename
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label={`${c.isActive ? 'Switch off' : 'Switch on'} ${c.name}`}
              disabled={update.isPending}
              onClick={() => toggle(c)}
            >
              {c.isActive ? 'Switch off' : 'Switch on'}
            </Button>
          </div>
        ),
    },
  ];
  return (
    <>
      <DataTable
        columns={columns}
        rows={categories.data ?? []}
        rowKey={(c) => c.id}
        loading={categories.isPending}
        toolbar={
          <Button onClick={() => setDialog({ editing: null })}>
            <RiAddLine size={16} /> New category
          </Button>
        }
        empty={
          <EmptyState
            icon={<RiPriceTag3Line size={32} />}
            title="No categories yet"
            message="Add one, e.g. Office rent or Fuel."
          />
        }
      />
      {dialog ? <NameDialog editing={dialog.editing} onClose={() => setDialog(null)} /> : null}
    </>
  );
}
