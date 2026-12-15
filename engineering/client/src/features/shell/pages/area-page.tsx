import { AREAS, type Area, type AreaKey } from '../../../app/areas';
import { EmptyState, PageHeader } from '@ui';

/** The empty page each Engineering area shows until its milestone builds it. */
export function AreaPage({ areaKey }: { areaKey: AreaKey }) {
  const area: Area = AREAS[areaKey];
  const Icon = area.icon;
  return (
    <>
      <PageHeader title={area.title} />
      <div className="rounded-lg border border-border bg-card">
        <EmptyState
          icon={<Icon size={32} aria-hidden />}
          title="Not built yet"
          message={area.milestone ? `This page arrives in milestone ${area.milestone}.` : undefined}
        />
      </div>
    </>
  );
}
