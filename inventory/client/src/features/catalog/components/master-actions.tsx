import { RiMore2Line } from '@remixicon/react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@ui';

export type MasterAction = 'edit' | 'toggle' | 'delete';

/** Row menu for categories and units. Delete shows only when no product uses the row. */
export function MasterActions({
  name,
  isActive,
  productCount,
  onAction,
}: {
  name: string;
  isActive: boolean;
  productCount: number;
  onAction: (action: MasterAction) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={`Actions for ${name}`}>
            <RiMore2Line size={16} />
          </Button>
        }
      />
      <DropdownMenuContent>
        <DropdownMenuItem onClick={() => onAction('edit')}>Edit</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onAction('toggle')}>
          {isActive ? 'Deactivate' : 'Activate'}
        </DropdownMenuItem>
        {productCount === 0 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onClick={() => onAction('delete')}>
              Delete
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
