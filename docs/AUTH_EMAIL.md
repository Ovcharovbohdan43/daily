# Вход по почте: код подтверждения и письма через Resend

- Регистрация по почте: Supabase отправляет код из 6 цифр (шаблон `supabase/templates/confirmation.html`),
  приложение спрашивает его на экране аккаунта (`verifyOtp`, type `email`) и сразу входит.
  Вход с неподтверждённой почтой отправляет новый код и открывает тот же шаг.
- «Забыли пароль?»: код из 6 цифр (`recovery.html`) и новый пароль на одном шаге
  (`verifyOtp`, type `recovery`, затем `updateUser`).
- Язык письма: английский, русский, если в метаданных пользователя `locale = ru` (приложение передаёт
  язык при регистрации).
- Маскот в письмах: публичный бакет `email` (миграция `20261216120000_email_assets.sql`), файл
  `email/mascot.png`. Обновить: `npx supabase storage cp <файл> ss:///email/mascot.png --experimental --linked --yes`.

## Настройка

1. Resend → API Keys → ключ с правом **Sending access**, домен `dailyplannerai.site`.
2. Записать его в `supabase/.env` (файл не коммитится): `RESEND_API_KEY=re_...`
3. Проверить и отправить настройки из `supabase/config.toml` (меняется только то, что там объявлено):
   `npx supabase config diff`, затем `npx supabase config push --yes`.

Отправитель: `Daily <no-reply@dailyplannerai.site>`. Лимит Supabase: 60 писем в час на проект,
одно письмо в минуту на адрес, код действует 1 час.
