import { zodResolver } from '@hookform/resolvers/zod';
import { RiAddLine, RiCalendarEventLine, RiMore2Line } from '@remixicon/react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { formatBizDate, todayBizDate } from '@shared/dates';
import { holidayInputSchema, type HolidayFormInput, type HolidayInput, type HolidayView } from '@shared/schemas/holidays';
import {
  Button,
  ConfirmDialog,
  DataTable,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  toast,
  type Column,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useHolidays, useRemoveHoliday, useSaveHoliday } from '../queries';

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });
const weekdayOf = (date: string) => WEEKDAY.format(new Date(`${date}T00:00:00Z`));

function HolidayDialog({ holiday, onClose }: { holiday: HolidayView | null; onClose: () => void }) {
  const save = useSaveHoliday();
  const form = useForm<HolidayFormInput, unknown, HolidayInput>({
    resolver: zodResolver(holidayInputSchema),
    defaultValues: { date: holiday?.date ?? todayBizDate(), name: holiday?.name ?? '' },
  });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (input) => {
    try {
      await save.mutateAsync({ id: holiday?.id ?? null, input });
      toast.success(holiday ? 'Holiday saved' : 'Holiday added');
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: ['date', 'name'] });
    }
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>{holiday ? `Edit ${holiday.name}` : 'Add holiday'}</DialogTitle>
        <DialogDescription>Attendance shows this day as Holiday, and leave doesn’t count it.</DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <Field label="Date" htmlFor="holiday-date" error={errors.date?.message}>
            <Controller
              control={form.control}
              name="date"
              render={({ field }) => <DatePicker id="holiday-date" value={field.value} aria-invalid={Boolean(errors.date)} onValueChange={field.onChange} />}
            />
          </Field>
          <Field label="Name" htmlFor="holiday-name" error={errors.name?.message}>
            <Input id="holiday-name" aria-invalid={Boolean(errors.name)} {...form.register('name')} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : holiday ? 'Save holiday' : 'Add holiday'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** HR → Holidays (Admin): the public and company holidays of a year. Everyone else reads them through attendance and leave. */
export function HolidaysPage() {
  const thisYear = Number(todayBizDate().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [open, setOpen] = useState<{ kind: 'edit' | 'remove'; holiday: HolidayView } | { kind: 'create' } | null>(null);
  const list = useHolidays(year);
  const remove = useRemoveHoliday();
  const close = () => setOpen(null);
  const removing = open?.kind === 'remove' ? open.holiday : null;
  const years = [thisYear - 1, thisYear, thisYear + 1].map((y) => ({ value: String(y), label: String(y) }));

  const columns: Column<HolidayView>[] = [
    { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (h) => formatBizDate(h.date) },
    { key: 'day', header: 'Day', cell: (h) => weekdayOf(h.date) },
    { key: 'name', header: 'Holiday', cell: (h) => <span className="font-semibold">{h.name}</span> },
    {
      key: 'actions',
      header: '',
      className: 'w-12',
      cell: (h) => (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon" aria-label={`Actions for ${h.name}`}>
                <RiMore2Line size={16} />
              </Button>
            }
          />
          <DropdownMenuContent>
            <DropdownMenuItem onClick={() => setOpen({ kind: 'edit', holiday: h })}>Edit</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setOpen({ kind: 'remove', holiday: h })}>Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Holidays"
        description="Public and company holidays. Weekend days are set in Settings → Attendance rules."
        actions={
          <Button onClick={() => setOpen({ kind: 'create' })}>
            <RiAddLine size={18} />
            Add holiday
          </Button>
        }
      />
      <DataTable
        columns={columns}
        rows={list.data ?? []}
        rowKey={(h) => h.id}
        loading={list.isPending}
        toolbar={<Select aria-label="Year" className="w-28" value={String(year)} options={years} onValueChange={(v) => setYear(Number(v))} />}
        empty={<EmptyState icon={<RiCalendarEventLine size={32} />} title={`No holidays in ${String(year)} yet`} message="Add the public holidays for the year." />}
      />
      {open?.kind === 'create' || open?.kind === 'edit' ? <HolidayDialog holiday={open.kind === 'edit' ? open.holiday : null} onClose={close} /> : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={`Delete ${removing?.name ?? 'this holiday'}?`}
        description="The day goes back to a normal working day."
        confirmLabel="Delete"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (!removing) return;
          remove.mutate(removing.id, {
            onSuccess: () => {
              close();
              toast.success('Holiday deleted');
            },
            onError: (err) => showError(err),
          });
        }}
      />
    </>
  );
}
