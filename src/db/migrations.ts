/**
 * Ordered schema migrations. NEVER edit a shipped migration: append a new one.
 * Index in the array + 1 = schema version (stored in PRAGMA user_version).
 */
export const migrations: string[] = [
  // v1 — tasks, attachments, key/value meta
  `
  CREATE TABLE IF NOT EXISTS tasks (
    id           TEXT PRIMARY KEY NOT NULL,
    title        TEXT NOT NULL,
    notes        TEXT NOT NULL DEFAULT '',
    list         TEXT NOT NULL DEFAULT 'inbox',
    remind_at    INTEGER,            -- ms epoch; anchor occurrence for repeats
    repeat_rule  TEXT NOT NULL DEFAULT 'none',
    snooze_at    INTEGER,            -- one-off extra fire time (snooze)
    priority     INTEGER NOT NULL DEFAULT 0,
    done_at      INTEGER,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    deleted_at   INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_remind ON tasks(remind_at) WHERE deleted_at IS NULL;
  CREATE INDEX IF NOT EXISTS idx_tasks_done ON tasks(done_at);

  CREATE TABLE IF NOT EXISTS attachments (
    id             TEXT PRIMARY KEY NOT NULL,
    task_id        TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    local_uri      TEXT NOT NULL,
    remote_path    TEXT,
    mime           TEXT,
    size           INTEGER,
    upload_status  TEXT NOT NULL DEFAULT 'local',  -- local | queued | uploaded | failed
    created_at     INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_attachments_task ON attachments(task_id);

  CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  `,
  // v2 — early reminder («за день») + checklist inside a task
  `
  ALTER TABLE tasks ADD COLUMN pre_remind_min INTEGER;

  CREATE TABLE IF NOT EXISTS checklist_items (
    id          TEXT PRIMARY KEY NOT NULL,
    task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    text        TEXT NOT NULL,
    done        INTEGER NOT NULL DEFAULT 0,
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_checklist_task ON checklist_items(task_id, position);
  `,
  // v3 — custom lists, completion history (stats), day notes (journal), checklist templates
  `
  CREATE TABLE IF NOT EXISTS lists (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    color       TEXT NOT NULL,
    icon        TEXT NOT NULL,
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO lists (id, name, color, icon, position, created_at) VALUES
    ('inbox', 'Входящие', '#8E8E93', 'tray.fill', 0, 0),
    ('work', 'Работа', '#2F6BFF', 'briefcase.fill', 1, 0),
    ('personal', 'Личное', '#2DA44E', 'house.fill', 2, 0);

  CREATE TABLE IF NOT EXISTS completions (
    id       TEXT PRIMARY KEY NOT NULL,
    task_id  TEXT NOT NULL,
    done_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_completions_done ON completions(done_at);
  INSERT OR IGNORE INTO completions (id, task_id, done_at)
    SELECT id || '_c', id, done_at FROM tasks WHERE done_at IS NOT NULL;

  CREATE TABLE IF NOT EXISTS day_notes (
    day         TEXT PRIMARY KEY NOT NULL,   -- YYYY-MM-DD, local
    text        TEXT NOT NULL DEFAULT '',
    updated_at  INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS templates (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    items       TEXT NOT NULL,               -- JSON array of strings
    created_at  INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO templates (id, name, items, created_at) VALUES
    ('tpl_trip', 'Командировка', '["Билеты","Гостиница","Документы и паспорт","Зарядки и ноутбук","Командировочные / аванс","Отчёт после поездки"]', 0),
    ('tpl_month', 'Закрытие месяца', '["Сверить счета","Выставить счета клиентам","Акты и закрывающие документы","Отчёт руководителю","План на следующий месяц"]', 0),
    ('tpl_morning', 'Утро', '["Почта и мессенджеры","Просмотреть задачи на день","Три главных дела","Календарь встреч"]', 0);
  `,
  // v4: «не отстану» (repeat a missed reminder every N minutes)
  `ALTER TABLE tasks ADD COLUMN nag_min INTEGER;`,
  // v5: any file as an attachment, with its original name
  `ALTER TABLE attachments ADD COLUMN name TEXT;`,
  // v6: the assistant's memory (facts the user asked it to keep). The full-text index over it is
  // created outside migrations (src/db/memory-index.ts): FTS5 is missing on web, and a failed
  // CREATE VIRTUAL TABLE here would block the whole app from starting.
  `
  CREATE TABLE IF NOT EXISTS memories (
    id          TEXT PRIMARY KEY NOT NULL,
    text        TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    deleted_at  INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_memories_updated ON memories(updated_at);
  `,
];
