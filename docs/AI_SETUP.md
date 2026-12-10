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
