/**
 * DBの構造。版の順に並べる。
 *
 * 一度コミットした版は書き換えない。構造を変えるときは、末尾に版を足す。
 * 日付は「2027-01-16」、時刻は「12:15」、日時は「2027-01-16T12:15:00+09:00」で入れる。
 */
export const SCHEMA_VERSIONS: readonly string[] = [
  `
  -- 通常用か、評価用か。1行だけ
  CREATE TABLE database_info (
    purpose TEXT NOT NULL CHECK (purpose IN ('normal', 'evaluation'))
  ) STRICT;

  -- 予約番号は id から作る。AUTOINCREMENT なので、番号は使い回されない
  CREATE TABLE reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL CHECK (status IN ('reserved', 'in_use', 'settled', 'cancelled')),
    room TEXT NOT NULL CHECK (room IN ('A', 'B', 'C', 'D')),
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL CHECK (start_time < end_time),
    group_name TEXT NOT NULL CHECK (group_name <> ''),
    people INTEGER NOT NULL CHECK (people >= 1),
    memo TEXT NOT NULL,
    price INTEGER NOT NULL CHECK (price > 0),
    created_at TEXT NOT NULL,
    checked_in_at TEXT,
    settled_at TEXT,
    payment_method TEXT CHECK (payment_method IN ('cash', 'card')),
    cancel_reason TEXT CHECK (cancel_reason <> ''),
    CHECK ((checked_in_at IS NOT NULL) = (status IN ('in_use', 'settled'))),
    CHECK ((settled_at IS NOT NULL) = (status = 'settled')),
    CHECK ((payment_method IS NOT NULL) = (status = 'settled')),
    CHECK ((cancel_reason IS NOT NULL) = (status = 'cancelled'))
  ) STRICT;
  CREATE INDEX reservations_by_date ON reservations (date);

  CREATE TABLE maintenances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version INTEGER NOT NULL DEFAULT 1,
    room TEXT NOT NULL CHECK (room IN ('A', 'B', 'C', 'D')),
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL CHECK (start_time < end_time),
    reason TEXT NOT NULL CHECK (reason <> ''),
    created_at TEXT NOT NULL,
    released_at TEXT
  ) STRICT;
  CREATE INDEX maintenances_by_date ON maintenances (date);

  -- 予約の操作履歴。changes は変更のときだけ、項目ごとの前後の値をJSONで持つ
  CREATE TABLE reservation_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reservation_id INTEGER NOT NULL REFERENCES reservations (id),
    type TEXT NOT NULL CHECK (type IN ('created', 'changed', 'cancelled', 'checked_in', 'settled')),
    occurred_at TEXT NOT NULL,
    changes TEXT CHECK (json_valid(changes)),
    CHECK ((changes IS NOT NULL) = (type = 'changed'))
  ) STRICT;
  CREATE INDEX reservation_events_by_reservation ON reservation_events (reservation_id);

  -- 成功した確定操作。同じ番号の要求には、保存した応答を返す
  CREATE TABLE operations (
    key TEXT PRIMARY KEY,
    request TEXT NOT NULL,
    status INTEGER NOT NULL,
    response TEXT NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;

  -- 室をふさいでいる枠。重なりの判定と空室検索は、必ずこれを使う
  CREATE VIEW occupied_slots AS
    SELECT 'reservation' AS kind, id, room, date, start_time, end_time
    FROM reservations WHERE status <> 'cancelled'
    UNION ALL
    SELECT 'maintenance' AS kind, id, room, date, start_time, end_time
    FROM maintenances WHERE released_at IS NULL;
  `,
];
