/** @ui: the one component kit for this client (docs/design-system.md). Pages import from here only. */
export { cn } from './lib/cn';
export { formatMoney, formatQty } from './lib/format';
export { STATUS, statusOf } from './status';
export { Button, buttonVariants, type ButtonProps } from './components/button';
export { Input, Textarea, DatePicker, Label, Field, fieldClass } from './components/input';
export { Checkbox } from './components/checkbox';
export { Select, type SelectOption } from './components/select';
export {
  Dialog,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
} from './components/dialog';
export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  Popover,
  PopoverTrigger,
  PopoverContent,
  Tooltip,
  TooltipProvider,
} from './components/menu';
export { Tabs, TabsList, TabsTab, TabsPanel } from './components/tabs';
export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from './components/table';
export { Badge, badgeVariants, type BadgeTone } from './components/badge';
export { Skeleton } from './components/skeleton';
export { Toaster, toast } from './components/toaster';
export { AppShell, Brand, Sidebar, type NavItem, type NavSection } from './components/app-shell';
export { ImportDialog } from './components/import-dialog';
export {
  Money,
  StatusBadge,
  PageHeader,
  EmptyState,
  ConfirmDialog,
  DataTable,
  LineItems,
  Facts,
  linkClass,
  type Column,
  type LineColumn,
} from './components/custom';
export { ColumnChart, CountUp, MoneyFigure, ShareBar, type ColumnPoint } from './components/chart';
export { Circuit } from './components/circuit';
