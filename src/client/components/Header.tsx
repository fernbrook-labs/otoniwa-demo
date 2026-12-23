import { formatClock } from '../../shared/datetime.ts';
import { SCREENS, type ScreenPath } from '../../shared/screens.ts';
import { Link, useLastSearches } from '../router.tsx';
import styles from './Header.module.css';
import { Logo } from './Logo.tsx';

interface HeaderProps {
  current: ScreenPath;
  /** サーバーの現在日時。取得できるまでは null */
  now: string | null;
}

export function Header({ current, now }: HeaderProps) {
  const lastSearches = useLastSearches();

  return (
    <header className={styles.header}>
      <p className={styles.brand}>
        <Logo />
        <span className={styles.name}>音庭</span>
        <span className={styles.roman}>OTONIWA</span>
      </p>
      <nav className={styles.nav} aria-label="画面">
        {SCREENS.map(({ path, name }) => (
          <Link
            key={path}
            to={path + (lastSearches[path] ?? '')}
            className={styles.tab}
            aria-current={path === current ? 'page' : undefined}
          >
            {name}
          </Link>
        ))}
      </nav>
      <p className={styles.status}>
        <span>受付</span>
        {now && (
          <time className={styles.clock} dateTime={now}>
            {formatClock(now)}
          </time>
        )}
      </p>
    </header>
  );
}
