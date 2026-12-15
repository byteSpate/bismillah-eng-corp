/**
 * The three adjustment pages load as one lazy chunk: each separate chunk adds a hashed file name to
 * the entry's preload map, and the entry bundle is at its NFR-8 limit.
 */
export { NewStockAdjustmentPage } from './new-stock-adjustment-page';
export { StockAdjustmentPage } from './stock-adjustment-page';
export { StockAdjustmentsPage } from './stock-adjustments-page';
