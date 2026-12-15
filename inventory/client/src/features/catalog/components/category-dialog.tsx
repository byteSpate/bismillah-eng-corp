import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { categoryInputSchema, type CategoryInput, type CategoryView } from '@shared/schemas/catalog';
import { Button, Dialog, DialogContent, DialogFooter, DialogTitle, Field, Input, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { useSaveCategory } from '../queries';

export function CategoryDialog({
  category,
  onClose,
}: {
  category: CategoryView | null;
  onClose: () => void;
}) {
  const save = useSaveCategory();
  const form = useForm<CategoryInput>({
    resolver: zodResolver(categoryInputSchema),
    defaultValues: { name: category?.name ?? '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (input) => {
    try {
      await save.mutateAsync(category ? { id: category.id, input } : { id: null, input });
      toast.success(category ? 'Category saved' : 'Category added');
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: ['name'] });
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>{category ? `Rename ${category.name}` : 'Add category'}</DialogTitle>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <Field label="Name" htmlFor="category-name" error={errors.name?.message}>
            <Input
              id="category-name"
              autoFocus
              aria-invalid={Boolean(errors.name)}
              {...form.register('name')}
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : category ? 'Save category' : 'Add category'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
