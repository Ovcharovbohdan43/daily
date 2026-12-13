# Вход по почте: код подтверждения и письма через Resend

- Регистрация по почте: Supabase отправляет код из 6 цифр (шаблон `supabase/templates/confirmation.html`),
  приложение спрашивает его на экране аккаунта (`verifyOtp`, type `email`) и сразу входит.
  Вход с неподтверждённой почтой отправляет новый код и открывает тот же шаг.
- «Забыли пароль?»: код из 6 цифр (`recovery.html`) и новый пароль на одном шаге
  (`verifyOtp`, type `recovery`, затем `updateUser`).
- Язык письма: английский, русский, если в метаданных пользователя `locale = ru` (приложение передаёт
  язык при регистрации).
- После смены пароля приходит уведомление «Пароль изменён» (`password_changed.html`,
  `[auth.email.notification.password_changed]`): если это были не вы, письмо подсказывает, что делать.
- Код стоит в начале темы письма и в скрытой строке превью: его видно прямо в уведомлении на iPhone.
- Картинки в письмах: публичный бакет `email` (миграция `20261216120000_email_assets.sql`). Исходники лежат в
  `supabase/email-assets/`: `mascot-mail.png` (Дейли с конвертом, письма с кодом) и `mascot.png` (машет лапой,
  остальные письма; исходник пока только в бакете). Загрузить или обновить:
  `npx supabase storage cp supabase/email-assets/mascot-mail.png ss:///email/mascot-mail.png --experimental --linked --yes`.

## Настройка

1. Resend → API Keys → ключ с правом **Sending access**, домен `dailyplannerai.site`.
2. Записать его в `supabase/.env` (файл не коммитится): `RESEND_API_KEY=re_...`
3. Проверить и отправить настройки из `supabase/config.toml` (меняется только то, что там объявлено):
   `npx supabase config diff`, затем `npx supabase config push --yes`.

Отправитель: `Daily <no-reply@dailyplannerai.site>`. Лимит Supabase: 60 писем в час на проект,
одно письмо в минуту на адрес, код действует 1 час.

## Тексты и шаблоны писем

HTML в `supabase/templates/` генерируется, руками его не править. Тексты (русский и английский), тема,
превью-строка живут в `scripts/emails/content.ts`, вёрстка в `scripts/emails/render.ts`.

```bash
npm run emails:build             # пересобрать supabase/templates/*.html
npm run emails:build -- --check  # только проверить, что файлы актуальны
npm run emails:preview           # все письма на всех языках: dist/emails/index.html
npm run emails:send -- me@example.com                # тестовые письма через Resend (ключ из supabase/.env)
npm run emails:send -- me@example.com recovery en    # одно письмо, один язык
```

Новое письмо: добавить его в `TEMPLATES`, собрать, объявить в `supabase/config.toml` с той же темой
(тест `tests/emails.test.ts` проверяет и актуальность файлов, и config.toml), затем
`npx supabase config diff` и `npx supabase config push --yes`.

Условия Go-шаблонов в теме письма Supabase не документирует (переменные работают), поэтому тема двуязычная.
`{{ if eq .Data.locale "ru" }}` без проверки `{{ if .Data.locale }}` падает у пользователей без locale
(вход через Apple): генератор всегда ставит эту проверку.
