import { RiDownload2Line } from '@remixicon/react';
import { useState } from 'react';
import type { ProductImportResult } from '@shared/schemas/catalog';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@ui';
import { showError } from '../../../lib/errors';
import { catalogApi } from '../api';
import { useImportProducts } from '../queries';

/**
 * FR-A1-04: upload → dry run shows every row error → fix the file → import.
 * Rows whose code exists update that product; stock is never changed by an import.
 */
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<ProductImportResult | null>(null);
  const run = useImportProducts();

  const submit = (commit: boolean) => {
    if (!file) return;
    run.mutate(
      { file, commit },
      {
        onSuccess: (result) => {
          if (result.committed) {
            toast.success(`Imported ${result.toCreate} new and ${result.toUpdate} updated products`);
            onClose();
          } else {
            setCheck(result);
          }
        },
        onError: (err) => showError(err),
      },
    );
  };

  const ready = check !== null && check.errors.length === 0 && check.toCreate + check.toUpdate > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>Import products from Excel</DialogTitle>
        <DialogDescription>
          Fill in the template and upload it. We check every row first; nothing is saved until you import. A
          code that already exists updates that product (stock is not changed).
        </DialogDescription>
        <div className="flex flex-col gap-4">
          <Button
            variant="outline"
            className="self-start"
            onClick={() => {
              catalogApi.downloadTemplate().catch((err: unknown) => showError(err));
            }}
          >
            <RiDownload2Line size={18} />
            Download template
          </Button>
          <Field label="Excel file (.xlsx)" htmlFor="import-file">
            <Input
              id="import-file"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setCheck(null);
              }}
            />
          </Field>

          {check ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm">
                {check.total} rows: <span className="font-semibold">{check.toCreate} new</span>,{' '}
                <span className="font-semibold">{check.toUpdate} to update</span>
                {check.errors.length ? (
                  <>
                    , <span className="font-semibold text-danger">{check.errors.length} problems</span>. Fix
                    them in the file and check again.
                  </>
                ) : (
                  '. No problems found.'
                )}
              </p>
              {check.errors.length ? (
                <div className="max-h-72 overflow-auto rounded-md border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-16">Row</TableHead>
                        <TableHead className="w-36">Column</TableHead>
                        <TableHead>Problem</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {check.errors.map((e, i) => (
                        <TableRow key={`${e.row}-${e.column ?? ''}-${i}`}>
                          <TableCell className="tabular-nums">{e.row}</TableCell>
                          <TableCell>{e.column ?? '—'}</TableCell>
                          <TableCell>{e.message}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {ready ? (
            <Button disabled={run.isPending} onClick={() => submit(true)}>
              {run.isPending ? 'Importing…' : `Import ${check.toCreate + check.toUpdate} products`}
            </Button>
          ) : (
            <Button disabled={!file || run.isPending} onClick={() => submit(false)}>
              {run.isPending ? 'Checking…' : 'Check file'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
