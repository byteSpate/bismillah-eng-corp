import { ImportDialog, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { catalogApi } from '../api';
import { useImportProducts } from '../queries';

/** FR-A1-04. Rows whose code exists update that product; stock is never changed by an import. */
export function ProductImportDialog({ onClose }: { onClose: () => void }) {
  const run = useImportProducts();
  return (
    <ImportDialog
      title="Import products from Excel"
      description="Fill in the template and upload it. We check every row first; nothing is saved until you import. A code that already exists updates that product (stock is not changed)."
      noun="products"
      run={(file, commit) => run.mutateAsync({ file, commit })}
      onDownloadTemplate={() => {
        catalogApi.downloadTemplate().catch((err: unknown) => showError(err));
      }}
      onImported={(r) => {
        toast.success(`Imported ${r.toCreate} new and ${r.toUpdate} updated products`);
        onClose();
      }}
      onError={(err) => showError(err)}
      onClose={onClose}
    />
  );
}
