import type { ComponentType } from 'react';
import { SCREENS, type ScreenPath } from '../shared/screens.ts';
import styles from './App.module.css';
import { type ServerClock, useServerClock } from './clock.ts';
import { Header } from './components/Header.tsx';
import { MaintenancePanel } from './components/MaintenancePanel.tsx';
import { NewMaintenancePanel } from './components/NewMaintenancePanel.tsx';
import { NewReservationPanel } from './components/NewReservationPanel.tsx';
import { Notice } from './components/Notice.tsx';
import { ReservationPanel } from './components/ReservationPanel.tsx';
import { usePanel, usePathname } from './router.tsx';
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
  const panel = usePanel();
  const clock = useServerClock();
  const current = SCREENS.find(({ path }) => path === pathname)?.path ?? '/';
  const Screen = COMPONENTS[current];

  return (
    <>
      <Header current={current} now={clock.now} />
      <main className={styles.main} tabIndex={-1}>
        <Notice />
        <Screen clock={clock} />
      </main>
      {panel?.name === 'reservation' && <ReservationPanel {...panel} clock={clock} />}
      {panel?.name === 'new-reservation' && <NewReservationPanel {...panel} clock={clock} />}
      {panel?.name === 'maintenance' && <MaintenancePanel {...panel} clock={clock} />}
      {panel?.name === 'new-maintenance' && <NewMaintenancePanel {...panel} clock={clock} />}
    </>
  );
}
