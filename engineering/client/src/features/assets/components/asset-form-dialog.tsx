import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { ASSET_TYPES, ASSET_TYPE_LABELS } from '@shared/enums';
import { assetInputSchema, type AssetFormInput, type AssetInput, type AssetView } from '@shared/schemas/assets';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Field, Input, Select, Textarea, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { useSaveAsset } from '../queries';

export const ASSET_TYPE_OPTIONS = ASSET_TYPES.map((t) => ({ value: t, label: ASSET_TYPE_LABELS[t] }));
const FIELDS = ['tagNo', 'name', 'type', 'serialNo', 'notes'] as const;

/** Add an asset (it starts In store) or edit its details (FR-B3-01). No price or supplier (FR-B3-03). */
export function AssetFormDialog({ asset, onClose, onSaved }: { asset: AssetView | null; onClose: () => void; onSaved?: (a: AssetView) => void }) {
  const save = useSaveAsset();
  const form = useForm<AssetFormInput, unknown, AssetInput>({
    resolver: zodResolver(assetInputSchema),
    defaultValues: {
      tagNo: asset?.tagNo ?? '',
      name: asset?.name ?? '',
      type: asset?.type ?? 'TOOL',
      serialNo: asset?.serialNo ?? '',
      notes: asset?.notes ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async () => {
    const input = form.getValues();
    try {
      const saved = await save.mutateAsync(asset ? { id: asset.id, input } : { id: null, input });
      toast.success(asset ? 'Asset saved' : 'Asset added');
      onSaved?.(saved);
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  const text = (name: 'tagNo' | 'name' | 'serialNo', label: string, hint?: string) => (
    <Field label={label} htmlFor={`asset-${name}`} error={errors[name]?.message} hint={hint}>
      <Input id={`asset-${name}`} aria-invalid={Boolean(errors[name])} {...form.register(name)} />
    </Field>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogTitle>{asset ? `Edit ${asset.tagNo}` : 'Add asset'}</DialogTitle>
        <DialogDescription>{asset ? 'Change its details. Give and take back from its page.' : 'It starts In store. Give it to someone from its page.'}</DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {text('tagNo', 'Tag number', 'The label on the item, e.g. TL-001.')}
            <Field label="Type" htmlFor="asset-type" error={errors.type?.message}>
              <Controller
                control={form.control}
                name="type"
                render={({ field }) => <Select id="asset-type" value={field.value} options={ASSET_TYPE_OPTIONS} onValueChange={field.onChange} />}
              />
            </Field>
            {text('name', 'Name')}
            {text('serialNo', 'Serial number (optional)')}
          </div>
          <Field label="Notes (optional)" htmlFor="asset-notes" error={errors.notes?.message}>
            <Textarea id="asset-notes" {...form.register('notes')} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : asset ? 'Save asset' : 'Add asset'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
