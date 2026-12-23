import { useRef } from 'react';
import type { ReservationSearchResponse } from '../../shared/api.ts';
import {
  checkSearchConditions,
  NO_CONDITIONS,
  type SearchConditions,
} from '../../shared/search.ts';
import { useApi } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { LoadNotice } from '../components/LoadNotice.tsx';
import { ReservationList } from '../components/ReservationList.tsx';
import { SearchForm } from '../components/SearchForm.tsx';
import { useIsWide } from '../media.ts';
import { navigate, useSearch } from '../router.tsx';
import { fromQuery, toQuery } from '../search.ts';
import buttonStyles from '../styles/button.module.css';
import styles from './SearchScreen.module.css';

/** 予約を条件で探す画面。最後に検索した条件を、URLに持つ。 */
export function SearchScreen({ clock }: { clock: ServerClock }) {
  const isWide = useIsWide();
  const resultRef = useRef<HTMLElement>(null);
  const query = useSearch();
  const conditions = fromQuery(query);
  const isSearched = query !== '' && !checkSearchConditions(conditions);
  const path = `/api/reservations${toQuery(conditions)}`;
  const result = useApi<ReservationSearchResponse>(isSearched ? path : null);
  const reservations = result.data?.reservations;
  const hasConditions = Object.values(conditions).some((value) => value !== '');

  const search = (next: SearchConditions) => {
    const nextQuery = toQuery(next);
    if (isSearched && nextQuery === toQuery(conditions)) result.reload();
    else navigate(window.location.pathname + nextQuery, { replace: true });
  };
  const focusResult = () => resultRef.current?.focus({ preventScroll: true });

  return (
    <>
      <h1 className={styles.title}>予約検索</h1>
      <SearchForm
        query={query}
        today={clock.now?.slice(0, 10) ?? null}
        onSubmit={(next) => {
          // スマートフォンでは、欄にフォーカスがある間、キーボードが結果を隠す
          if (!isWide) focusResult();
          search(next);
        }}
      />
      <section ref={resultRef} className={styles.result} tabIndex={-1} aria-label="検索の結果">
        {result.failed && (
          <LoadNotice
            failed
            loading={result.loading}
            stale={reservations !== undefined}
            onRetry={result.reload}
          />
        )}
        {(reservations || !result.failed) && (
          <div className={reservations?.length ? styles.summary : styles.empty}>
            {/* 要素を残したまま文だけを変え、結果が読み上げられるようにする */}
            <p role="status">
              {!isSearched ? (
                '空欄のまま検索すると、全件を表示します。'
              ) : !reservations ? (
                <span className="loading">予約を探しています…</span>
              ) : reservations.length > 0 ? (
                `予約 ${reservations.length} 件`
              ) : hasConditions ? (
                '条件に合う予約がありません'
              ) : (
                '予約がまだありません'
              )}
            </p>
            {reservations && hasConditions && (
              <button
                type="button"
                className={buttonStyles.outline}
                onClick={() => {
                  // 条件がなくなると、このボタンも消える
                  focusResult();
                  search(NO_CONDITIONS);
                }}
              >
                条件を解除
              </button>
            )}
          </div>
        )}
        {reservations && <ReservationList reservations={reservations} />}
      </section>
    </>
  );
}
