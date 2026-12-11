# Разбор диктовки: настройка сервера

Схема: приложение записывает голос → функция Supabase `parse-tasks` → OpenAI распознаёт речь (gpt-transcribe) → Claude раскладывает текст на задачи → приложение показывает экран проверки.

Ключи OpenAI и Anthropic хранятся только на сервере. В приложении лежат лишь адрес функции и токен доступа к ней.

## 1. Аккаунты (один раз)

1. **Supabase**: https://supabase.com → New project (регион поближе, например Frankfurt). Запишите **Project ref**: это часть адреса `https://<ref>.supabase.co`.
2. **Anthropic**: https://console.anthropic.com → Billing (пополните на $5–10) → API Keys → Create key. Скопируйте ключ `sk-ant-...`.
3. **OpenAI**: https://platform.openai.com → Billing (пополните на $5) → API keys → Create. Скопируйте ключ `sk-...`.

## 2. Токен доступа к функции

Придумайте длинную случайную строку. Сгенерировать её можно так:

```
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

Это будет `PLANNER_TOKEN` на сервере и `EXPO_PUBLIC_AI_TOKEN` в приложении. Значения должны совпадать.

## 3. Развёртывание (в папке проекта)

```
npx supabase login
npx supabase link --project-ref <ref>
npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-... OPENAI_API_KEY=sk-... PLANNER_TOKEN=<токен>
npx supabase functions deploy parse-tasks --no-verify-jwt --use-api
```

`--use-api` собирает функцию на стороне Supabase без Docker. Если CLI не знает этот флаг, обновите CLI или уберите флаг (тогда понадобится Docker Desktop).

Необязательные настройки (через тот же `secrets set`):

| Секрет | По умолчанию | Что меняет |
|---|---|---|
| `CLAUDE_MODEL` | `claude-opus-5-5` | модель разбора, например `claude-haiku-5-5` (быстрее и дешевле) |
| `CLAUDE_EFFORT` | `low` | `medium` = точнее на запутанной речи, но медленнее |
| `TRANSCRIBE_MODEL` | `gpt-transcribe` | модель распознавания речи (запасная: `gpt-4o-transcribe`) |

## 4. Приложение

Скопируйте `.env.example` в `.env` и заполните:

```
EXPO_PUBLIC_AI_URL=https://<ref>.supabase.co/functions/v1/parse-tasks
EXPO_PUBLIC_AI_TOKEN=<токен>
```

Перезапустите Expo (`npx expo start`, переменные читаются при запуске) и сделайте Reload на телефоне.

## 5. Проверка

- С компьютера: `npm run eval:ai` прогоняет 15 проверочных фраз через сервер и показывает, что разобралось не так. Каждый прогон стоит несколько центов.
- На телефоне: «+» → кнопка микрофона → говорите → нажмите ещё раз → экран «Проверьте задачи».
- Логи функции: Supabase Dashboard → Edge Functions → parse-tasks → Logs.

## Ассистент «Дейли» (вкладка «Ассистент»)

Чат, которому можно задавать вопросы о своих делах и давать команды («перенеси звонок Ивану на пятницу», «что у меня завтра?»), а также просить запомнить факты («запомни: код домофона у мамы 1234») и потом спрашивать о них. Ассистента зовут Дейли (Daily); имя и рамки задаются в системном промпте (`supabase/functions/chat/prompt.ts`).

- При первом открытии вкладки показывается обучение (`src/app/assistant-intro.tsx`, флаг `meta.assistant_intro`); кнопка «?» в шапке открывает его снова.

- Функция `supabase/functions/chat`: принимает переписку, добавляет свой системный промпт и инструменты и делает один ход модели. Промпт и инструменты задаются только на сервере.
- Инструменты (`find_tasks`, `create_task`, `update_task`, `complete_task`, `reopen_task`, `delete_task`) выполняются на телефоне: задачи хранятся в локальной базе и на сервер не копируются, кроме того, что попадает в переписку. Каждое изменение показывается в чате карточкой с кнопкой «Отменить».
- В каждом сообщении пользователя приложение передаёт блок `<context>`: текущее время, списки, просроченные задачи, задачи на сегодня и на 7 дней вперёд.
- Доступ: только для вошедших пользователей (как у `parse-tasks`). Проверенный токен кешируется в функции до 5 минут, чтобы шаги одного ответа не ходили в Auth каждый раз.
- Ответ приходит потоком (server-sent events, `Accept: text/event-stream`), текст появляется по мере написания. Без этого заголовка функция отвечает обычным JSON.
- Если с прошлого сообщения задачи не менялись, `<context>` содержит только время: повестка уже есть в переписке.
- Переписка сохраняется на телефоне (`meta.chat_session`) и не попадает в резервные копии. После 4 часов без сообщений следующий вопрос начинает новый чат (`STALE_CHAT_MS` в `src/features/chat/session.ts`): каждый запрос отправляет всю переписку, и бесконечный чат дорожал бы с каждым сообщением. Всё, что стоит хранить дольше, лежит в памяти.
- Голосовой ввод: кнопка микрофона в поле ввода (когда оно пустое). Запись уходит в `parse-tasks` с `mode=transcribe` (только распознавание, без разбора задач), текст вставляется в поле, чтобы его можно было поправить перед отправкой.
- Поиск задач (`find_tasks`): сначала задачи со всеми словами запроса; если таких нет, задачи с любым из слов (по основе слова), лучшие первыми.
- Расходы: каждый ход пишет в логи функции строку `{"ev":"chat_usage", ...}` с токенами (`in`, `cache_read`, `cache_write`, `out`). Постоянная часть запроса (инструменты и промпт) одинакова для всех пользователей и кешируется на 1 час (`CHAT_CACHE_TTL=5m` вернёт 5 минут).
- Память: таблица `memories` в локальной SQLite и полнотекстовый индекс FTS5 (`src/db/memory-index.ts`; в web-сборке FTS нет, там работает простой поиск в JS). Инструменты `remember`, `recall`, `update_memory`, `forget`; каждое изменение показывается карточкой с «Отменить». `remember` сам возвращает до 3 похожих фактов, и модель удаляет устаревший без отдельного поиска. Удаление на экране «Память» стирает факт сразу; `forget` в чате мягкий (для «Отменить»), такие факты стираются при новом чате или через сутки и не попадают в резервную копию. База открыта с `PRAGMA secure_delete`, удалённое затирается в файле. В `<context>` уходит только число фактов, сами факты модель достаёт через `recall` (до 10 за раз), поэтому стоимость запроса не растёт с размером памяти. Экран «Память» (`src/app/memory.tsx`, также из Настроек): просмотр, поиск, правка, удаление. Память входит в резервную копию.
- Защита от использования «не по делу»:
  - промпт ограничивает темы задачами, планами и памятью; на остальное Дейли коротко отказывает и предлагает ближайшее, что может сделать;
  - дневной лимит ходов модели на пользователя (таблица `chat_usage`, миграции `20261211120000_chat_usage.sql` и `20261212120000_chat_usage_remaining.sql`). Считается каждый ход, а не каждое сообщение: изменённый клиент мог бы прятать вопросы в результатах инструментов. Обычное сообщение занимает 1-3 хода. Если вызов модели упал, ход возвращается. Остаток приходит в ответе (`remaining`), и когда осталось 10 или меньше, приложение показывает его над полем ввода;
  - от пользователя принимаются только текст и результаты инструментов (без картинок и файлов), набранный текст не длиннее 2000 символов (`message_too_long`), ответ ограничен `max_tokens: 8000`.
- Повторы: модель видит расписание словами («every 2 weeks on Wednesday, until 2026-12-20») и умеет завершать один раз (`complete_task`), пропускать (`skip_occurrence`), переносить только этот раз, менять расписание и дату окончания (`repeat_until`).

Развёртывание (`parse-tasks` тоже: у обеих общая схема повтора в `supabase/functions/_shared/repeat.ts`):

Перед первым развёртыванием этой версии примените миграцию лимитов, иначе чат ответит `server_misconfigured`:

```
npx supabase db push
```

```
npx supabase functions deploy chat --no-verify-jwt --use-api
npx supabase functions deploy parse-tasks --no-verify-jwt --use-api
```

Адрес по умолчанию берётся из `EXPO_PUBLIC_AI_URL` (`.../parse-tasks` заменяется на `.../chat`). Другой адрес можно задать через `EXPO_PUBLIC_CHAT_URL`.

| Секрет | По умолчанию | Что меняет |
|---|---|---|
| `CHAT_MODEL` | `claude-opus-5-5` | модель ассистента |
| `CHAT_EFFORT` | `low` | `medium` = вдумчивее на сложных просьбах, но медленнее |
| `CHAT_DAILY_TURNS_FREE` | `60` | ходов модели в день (UTC) для бесплатного аккаунта |
| `CHAT_DAILY_TURNS_PRO` | `300` | то же для Pro |
| `CHAT_CACHE_TTL` | `1h` | срок кеша постоянной части запроса; `5m` = как раньше |
| `PLANNER_TOKEN` | | секрет для `npm run eval:chat` и `npm run eval:ai` (запросы проверки не тратят лимиты пользователей) |

Проверка ассистента: `npm run eval:chat` (или `npm run eval:chat -- memory` для части кейсов). Кейсы в `scripts/ai-eval/chat-cases.json`: отказы не по теме, имя, память, задачи. Инструменты отвечают из маленького поддельного ежедневника; каждый ход модели оплачивается.

## Стоимость (ориентир)

Распознавание: доли цента за минуту. Разбор Claude Opus 5.5: около 1 цента за диктовку.

## Accounts and Pro (Supabase)

- Schema: `supabase/migrations/20261209120000_profiles_pro.sql` (applied). Table `public.profiles`
  (one row per user, created by a trigger on sign-up), RLS: a user can only READ their own row;
  nobody but the server can change `pro_until`.
- App env: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY` (publishable key; safe to ship).
  The session is stored in the iOS Keychain (`src/lib/supabase.ts`).
- `parse-tasks` accepts only `Authorization: Bearer <user access token>`; the old shared token
  works only for `npm run eval:ai` (`PLANNER_TOKEN` in .env, no `EXPO_PUBLIC_` prefix, so it is not bundled).
- `delete-account` function: deletes the signed-in user (App Store requires in-app account deletion).
- Grant Pro: `SUPABASE_ACCESS_TOKEN=sbp_... npm run pro -- me@example.com 2027-12-31` (or `forever`, `off`).
  In the app: `useAccount().pro`, guard actions with `requirePro(() => ...)` from `features/account/require-pro`.
- Sign-in methods: e-mail + password (works now; new accounts get a confirmation e-mail with a link),
  Sign in with Apple (code ready; needs the Apple provider enabled in Supabase, client IDs
  `host.exp.Exponent,com.dailyplanner.app`).
- Free tier limits: the built-in e-mail sender is rate-limited and custom e-mail templates (6-digit codes)
  need a custom SMTP provider (e.g. Resend). Set it up before inviting other users.
