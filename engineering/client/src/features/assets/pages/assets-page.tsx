import { RiAddLine, RiComputerLine, RiDownload2Line, RiUpload2Line } from '@remixicon/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ASSET_STATUSES, ASSET_STATUS_LABELS, ASSET_TYPES, ASSET_TYPE_LABELS, type AssetStatus, type AssetType } from '@shared/enums';
import type { AssetListItem } from '@shared/schemas/assets';
import { Button, DataTable, EmptyState, ImportDialog, PageHeader, Select, StatusBadge, linkClass, toast, type Column, type SelectOption } from '@ui';
import { formatBizDate } from '@shared/dates';
import { showError } from '../../../lib/errors';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { assetsApi } from '../api';
import { AssetFormDialog, ASSET_TYPE_OPTIONS } from '../components/asset-form-dialog';
import { useAssets, useImportAssets } from '../queries';

const PAGE_SIZE = 25;
const TYPE_FILTER: SelectOption<AssetType | 'ALL'>[] = [{ value: 'ALL', label: 'All types' }, ...ASSET_TYPE_OPTIONS];
const STATUS_FILTER: SelectOption<AssetStatus | 'ALL'>[] = [{ value: 'ALL', label: 'Any status' }, ...ASSET_STATUSES.map((s) => ({ value: s, label: ASSET_STATUS_LABELS[s] }))];
const OBJECT_ID = /^[a-f\d]{24}$/i;

const COLUMNS: Column<AssetListItem>[] = [
  {
    key: 'tagNo',
    header: 'Tag',
    className: 'whitespace-nowrap',
    cell: (a) => (
      <Link to={`/assets/${a.id}`} className={linkClass}>
        <span className="font-mono text-xs">{a.tagNo}</span>
      </Link>
    ),
  },
  {
    key: 'name',
    header: 'Asset',
    cell: (a) => (
      <div className="flex flex-col">
        <span className="font-semibold">{a.name}</span>
        {a.serialNo ? <span className="text-xs text-muted-foreground">S/N {a.serialNo}</span> : null}
      </div>
    ),
  },
  { key: 'type', header: 'Type', cell: (a) => ASSET_TYPE_LABELS[a.type] },
  { key: 'status', header: 'Status', cell: (a) => <StatusBadge status={a.status} /> },
  { key: 'holder', header: 'With', cell: (a) => a.holder?.name ?? '—' },
  { key: 'since', header: 'Since', className: 'whitespace-nowrap tabular-nums', cell: (a) => (a.heldSince ? formatBizDate(a.heldSince) : '—') },
];

/** Assets (FR-B3): what we own and who has it now. Admin only. */
export function AssetsPage() {
  const params = useListParams<'q' | 'type' | 'status' | 'holderId'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const type = ASSET_TYPES.find((t) => t === params.get('type'));
  const status = ASSET_STATUSES.find((s) => s === params.get('status'));
  const holderParam = params.get('holderId');
  const holderId = OBJECT_ID.test(holderParam) ? holderParam : undefined;
  const [open, setOpen] = useState<'create' | 'import' | null>(null);
  const close = () => setOpen(null);
  const list = useAssets({ page: params.page, limit: PAGE_SIZE, q, type, status, holderId });
  const importRun = useImportAssets();
  const filtered = q !== '' || type !== undefined || status !== undefined || holderId !== undefined;
  const holderName = holderId ? list.data?.rows[0]?.holder?.name : undefined;

  return (
    <>
      <PageHeader
        title="Assets"
        description="What we own and who has it now. Give and take back from an asset's page."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                assetsApi.exportFile().catch((err: unknown) => showError(err));
              }}
            >
              <RiDownload2Line size={18} />
              Export
            </Button>
            <Button variant="outline" onClick={() => setOpen('import')}>
              <RiUpload2Line size={18} />
              Import
            </Button>
            <Button onClick={() => setOpen('create')}>
              <RiAddLine size={18} />
              Add asset
            </Button>
          </>
        }
      />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(a) => a.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search tag, name or serial' }}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by type"
              className="w-40"
              value={type ?? 'ALL'}
              options={TYPE_FILTER}
              onValueChange={(value) => params.update({ type: value === 'ALL' ? undefined : value })}
            />
            <Select
              aria-label="Filter by status"
              className="w-36"
              value={status ?? 'ALL'}
              options={STATUS_FILTER}
              onValueChange={(value) => params.update({ status: value === 'ALL' ? undefined : value })}
            />
            {holderId ? (
              <Button variant="outline" size="sm" onClick={() => params.update({ holderId: undefined })}>
                With {holderName ?? 'one employee'} ✕
              </Button>
            ) : null}
          </div>
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiComputerLine size={32} />}
            title={filtered ? 'No assets match' : 'No assets yet'}
            message={filtered ? 'Try another search or filter.' : 'Add machines, tools and vehicles one by one or import them from Excel.'}
          />
        }
      />

      {open === 'create' ? <AssetFormDialog asset={null} onClose={close} /> : null}
      {open === 'import' ? (
        <ImportDialog
          title="Import assets from Excel"
          description="Fill in the template and upload it. We check every row first; nothing is saved until you import. A row with a tag we already have updates that asset's details."
          noun="assets"
          run={(file, commit) => importRun.mutateAsync({ file, commit })}
          onDownloadTemplate={() => {
            assetsApi.template().catch((err: unknown) => showError(err));
          }}
          onImported={(r) => {
            toast.success(`Imported ${String(r.toCreate)} new and ${String(r.toUpdate)} updated assets`);
            close();
          }}
          onError={(err) => showError(err)}
          onClose={close}
        />
      ) : null}
    </>
  );
}
