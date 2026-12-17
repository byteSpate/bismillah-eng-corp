import { useLocation, useNavigate } from 'react-router';
import { Tabs, TabsList, TabsTab } from '@ui';
import { AREAS } from '../../../app/areas';

const TABS = [AREAS.products, AREAS.categories, AREAS.units] as const;

/** Products, Categories and Units are one area (app-flow.md §3), switched with these tabs. */
export function CatalogTabs() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <Tabs
      value={TABS.find((t) => t.path === pathname)?.path ?? AREAS.products.path}
      onValueChange={(path: string) => {
        void navigate(path);
      }}
      className="mb-4"
    >
      <TabsList>
        {TABS.map((t) => (
          <TabsTab key={t.path} value={t.path}>
            {t.title}
          </TabsTab>
        ))}
      </TabsList>
    </Tabs>
  );
}
