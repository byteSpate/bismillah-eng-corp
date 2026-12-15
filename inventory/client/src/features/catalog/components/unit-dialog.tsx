import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { unitInputSchema, type UnitInput, type UnitView } from '@shared/schemas/catalog';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Label,
  toast,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useSaveUnit } from '../queries';

const FIELDS = ['name', 'shortName', 'allowDecimals'] as const;

export function UnitDialog({ unit, onClose }: { unit: UnitView | null; onClose: () => void }) {
  const save = useSaveUnit();
  const form = useForm<UnitInput>({
    resolver: zodResolver(unitInputSchema),
    defaultValues: {
      name: unit?.name ?? '',
      shortName: unit?.shortName ?? '',
      allowDecimals: unit?.allowDecimals ?? false,
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (input) => {
    try {
      await save.mutateAsync(unit ? { id: unit.id, input } : { id: null, input });
      toast.success(unit ? 'Unit saved' : 'Unit added');
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>{unit ? `Edit ${unit.name}` : 'Add unit'}</DialogTitle>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="unit-name" error={errors.name?.message}>
              <Input
                id="unit-name"
                autoFocus
                placeholder="Metre"
                aria-invalid={Boolean(errors.name)}
                {...form.register('name')}
              />
            </Field>
            <Field
              label="Short name"
              htmlFor="unit-short"
              error={errors.shortName?.message}
              hint="Shown next to quantities."
            >
              <Input
                id="unit-short"
                placeholder="m"
                aria-invalid={Boolean(errors.shortName)}
                {...form.register('shortName')}
              />
            </Field>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex items-start gap-2">
              <Controller
                control={form.control}
                name="allowDecimals"
                render={({ field }) => (
                  <Checkbox
                    id="unit-decimals"
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    className="mt-0.5"
                  />
                )}
              />
              <Label htmlFor="unit-decimals" className="flex flex-col gap-0.5">
                <span className="text-foreground">Allow decimals</span>
                <span className="text-xs">For things sold by length or weight, e.g. 12.5 m of cable.</span>
              </Label>
            </div>
            {errors.allowDecimals?.message ? (
              <p role="alert" className="text-xs text-danger">
                {errors.allowDecimals.message}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : unit ? 'Save unit' : 'Add unit'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
