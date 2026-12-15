import { RiDownload2Line } from '@remixicon/react';
import { useState, type ReactNode } from 'react';
import type { ImportResult } from '@shared/schemas/common';
import { Button } from './button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from './dialog';
import { Field, Input } from './input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';

/**
 * Excel import: pick a file → "Check file" runs the dry run and lists every row problem →
 * once clean, "Import N rows" commits. The caller supplies the API calls and what to say.
 */
export function ImportDialog({
  title,
  description,
  noun,
  run,
  onDownloadTemplate,
  onImported,
  onError,
  onClose,
}: {
  title: string;
  description: ReactNode;
  /** Plural, lower case: "products", "customers". */
  noun: string;
  run: (file: File, commit: boolean) => Promise<ImportResult>;
  onDownloadTemplate: () => void;
  onImported: (result: ImportResult) => void;
  onError: (error: unknown) => void;
  onClose: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<ImportResult | null>(null);
  const [pending, setPending] = useState(false);

  const submit = (commit: boolean) => {
    if (!file) return;
    setPending(true);
    run(file, commit)
      .then((result) => {
        if (result.committed) onImported(result);
        else setCheck(result);
      })
      .catch(onError)
      .finally(() => setPending(false));
  };

  const ready = check !== null && check.errors.length === 0 && check.toCreate + check.toUpdate > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <div className="flex flex-col gap-4">
          <Button variant="outline" className="self-start" onClick={onDownloadTemplate}>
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
                    , <span className="font-semibold text-danger">{check.errors.length} problems</span>. Fix them in the
                    file and check again.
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
            <Button disabled={pending} onClick={() => submit(true)}>
              {pending ? 'Importing…' : `Import ${check.toCreate + check.toUpdate} ${noun}`}
            </Button>
          ) : (
            <Button disabled={!file || pending} onClick={() => submit(false)}>
              {pending ? 'Checking…' : 'Check file'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
