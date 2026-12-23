import type { ComponentType } from 'react';
import { SCREENS, type ScreenPath } from '../shared/screens.ts';
import styles from './App.module.css';
import { type ServerClock, useServerClock } from './clock.ts';
import { Header } from './components/Header.tsx';
import { usePathname } from './router.tsx';
import { LedgerScreen } from './screens/LedgerScreen.tsx';
import { MaintenanceScreen } from './screens/MaintenanceScreen.tsx';
import { SalesScreen } from './screens/SalesScreen.tsx';
import { SearchScreen } from './screens/SearchScreen.tsx';

const COMPONENTS: Record<ScreenPath, ComponentType<{ clock: ServerClock }>> = {
  '/': LedgerScreen,
  '/search': SearchScreen,
  '/maintenance': MaintenanceScreen,
  '/sales': SalesScreen,
};

export function App() {
  const pathname = usePathname();
  const clock = useServerClock();
  const current = SCREENS.find(({ path }) => path === pathname)?.path ?? '/';
  const Screen = COMPONENTS[current];

  return (
    <>
      <Header current={current} now={clock.now} />
      <main className={styles.main}>
        <Screen clock={clock} />
      </main>
    </>
  );
}
