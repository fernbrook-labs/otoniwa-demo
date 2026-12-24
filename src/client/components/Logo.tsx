/** 店名の左に置く、音の波形を表す5本の縦線。 */
export function Logo() {
  return (
    <svg viewBox="0 0 32 34" width="32" height="34" fill="var(--accent)" aria-hidden="true">
      <rect x="0" y="10" width="4" height="14" rx="2" />
      <rect x="7" y="4" width="4" height="26" rx="2" />
      <rect x="14" y="0" width="4" height="34" rx="2" />
      <rect x="21" y="6" width="4" height="22" rx="2" />
      <rect x="28" y="11" width="4" height="12" rx="2" />
    </svg>
  );
}
