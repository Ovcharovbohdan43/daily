# Выпуск в App Store: что осталось после оплаты Apple Developer

Всё, что можно было сделать в коде, сделано: иконка, вход через Apple (entitlement), согласие на ИИ
(правило 5.1.2(i)), политика и поддержка на сайте и в приложении, удаление аккаунта, восстановление
покупок, экспортное шифрование, локализованные тексты разрешений, `eas.json`. Ниже то, что требует
аккаунта Apple, Expo или RevenueCat.

## 1. Expo / EAS

```bash
npx eas-cli@latest login
npx eas-cli@latest init            # создаёт проект EAS и пишет extra.eas.projectId в app.json
```

Публичные ключи (Supabase, адреса функций, политики, поддержки) уже лежат в `eas.json` → `build.base.env`.
Ключа RevenueCat там нет: добавьте его после шага 3.

```bash
npx eas-cli@latest env:create --name EXPO_PUBLIC_REVENUECAT_IOS_KEY --value appl_... \
  --environment production --environment preview --visibility plaintext
```

## 1a. Обновления без проверки Apple (EAS Update)

С версии 1.0.1 в сборке есть `expo-updates`. Политика `runtimeVersion: appVersion`: обновление
по воздуху попадает только в сборки с той же `version` из app.json.

- **Только JS и картинки/звуки внутри приложения** (тексты, логика, экраны): без сборки и проверки:
  ```bash
  npm run update:production -- "Короткое описание"
  ```
  Пользователь получит обновление при следующем холодном запуске (приложение скачивает его в фоне
  при старте и применяет со следующего запуска).
- **Нативные изменения** (новая библиотека с нативным кодом, правки app.json: плагины, разрешения,
  иконка, звук уведомлений): поднять `version` в app.json (1.0.1 → 1.0.2), собрать и отправить на проверку.
  Без поднятия версии обновление с новым нативным кодом может прийти в старую сборку и сломать её.
- Каналы: сборки профиля `production` слушают канал `production`, `preview` — `preview`.
- Сборка 1.0.0 (4) обновлений не получает: в ней нет `expo-updates`.

## 2. Apple Developer и App Store Connect

1. Оплатить Apple Developer Program.
2. Первая сборка сама зарегистрирует bundle ID `site.dailyplannerai.app`, включит Sign in with Apple и
   создаст сертификаты: `npx eas-cli@latest build --platform ios --profile production`.
3. В App Store Connect создать приложение с этим bundle ID. Основной язык: русский, добавить английский.
4. **Подписки**: группа «Daily Pro», месячная и годовая (ID как в RevenueCat), цены, локализованные
   названия и описания, скриншот пейвола для ревью.
5. **Agreements, Tax, and Banking**: подписать Paid Apps Agreement, иначе покупки не работают даже в TestFlight.

## 3. RevenueCat

1. Добавить iOS-приложение (bundle ID `site.dailyplannerai.app`), загрузить In-App Purchase Key из App Store Connect.
2. Завести продукты, entitlement `pro` и offering, как в тестовом магазине.
3. Публичный ключ `appl_...` → шаг 1 (`eas env:create`) и в `.env` для локальных сборок.

## 4. Supabase: вход через Apple

Authentication → Providers → Apple: включить, в **Client IDs** добавить `site.dailyplannerai.app`
(для нативного входа секрет не нужен). Без этого `signInWithIdToken` вернёт ошибку.

## 5. Карточка приложения

| Поле | Значение |
| --- | --- |
| Privacy Policy URL | https://dailyplannerai.site/privacy.html |
| Support URL | https://dailyplannerai.site/support.html |
| Marketing URL | https://dailyplannerai.site/ |
| Категория | Productivity, дополнительно Lifestyle |
| Возрастной рейтинг | Заполнить анкету честно. Из-за свободного чата с ИИ рейтинг, скорее всего, выйдет 13+, а не 4+ |
| Скриншоты | 6.9" (iPhone 16/17 Pro Max) обязательно; 6.5" по желанию. iPad не нужен (`supportsTablet: false`) |

### App Privacy («ярлык конфиденциальности»)

Данные, которые собираются и связаны с пользователем (Linked to You), без трекинга:

- **Contact Info → Email Address**: App Functionality (аккаунт).
- **Identifiers → User ID**: App Functionality (аккаунт, RevenueCat).
- **Purchases → Purchase History**: App Functionality (подписка).
- **User Content → Audio Data**: App Functionality (диктовка; не хранится).
- **User Content → Other User Content** (текст запросов, задачи для ответа; при включённой синхронизации задачи, списки, чек-листы, дневник, шаблоны и память хранятся на сервере): App Functionality.
- **User Content → Photos or Videos**: App Functionality, связано с пользователем (функция «Задачи из фото»: снимок уходит на сервер и в Anthropic, не хранится). Прикреплённые к задачам фото телефон не покидают.
- **Usage Data → Product Interaction**: App Functionality (счётчики ИИ-запросов для лимитов).

Tracking: **No**. Без синхронизации задачи, фото и память лежат только на телефоне. Синхронизация (Pro) включается вручную, поэтому «Other User Content» отмечен как собираемый.

### Заметки для ревьюера (App Review Information)

- Демо-аккаунт: создать в приложении по почте (например `review@dailyplannerai.site`), выдать Pro
  командой `npm run pro` и указать логин и пароль в App Store Connect.
- Текст заметки:
  > Daily is a planner. Tasks are stored on the device. The AI assistant and dictation require an
  > account and ask for permission before any data is sent to Anthropic (Claude) and OpenAI (speech
  > recognition); this can be withdrawn in Settings → About → AI features. The demo account has Pro.
  > Device sync (Pro) is off by default and is turned on in Settings → Account → Sync my devices.
  > Purchases need an account because AI credits and sync are stored on our server and shared
  > across the user's devices; Sign in with Apple is offered.
  > Widgets: Home Screen and Lock Screen («Today», «Quick add»). Siri / Shortcuts: «Add Task» and
  > «Dictate Task» open the add screen. Share sheet: «Daily» takes text and links.
  > Reminders use Time Sensitive notifications for the due time only; users can turn this off in
  > Settings → Focus, or in iOS Settings.
  > Account deletion: Settings → Account → Delete account.

## 5a. Новые функции: что нужно сделать один раз

- **Supabase**: применить миграцию синхронизации `supabase/migrations/20261219120000_sync.sql`
  (`npx supabase db push`). Без неё переключатель синхронизации покажет ошибку.
- **Apple Developer**: первая сборка EAS сама зарегистрирует App Group `group.site.dailyplannerai.app`,
  расширения `site.dailyplannerai.app.widgets` и `site.dailyplannerai.app.share` и права Time Sensitive.
  Если EAS спросит про App Group или профили для расширений, соглашаться.
- **Сборка**: виджеты, Siri и «Поделиться» работают только в нативной сборке (не в Expo Go).
- **Поддержка из приложения** (Настройки → Написать в поддержку):
  1. `npx supabase db push --remote` (миграция `20261220120000_support.sql`, таблица обращений);
  2. `npx supabase secrets set RESEND_API_KEY=re_...` (тот же ключ, что в `supabase/.env` для писем входа);
     по желанию `SUPPORT_TO` (по умолчанию hello@dailyplannerai.site) и `SUPPORT_FROM`;
  3. `npx supabase functions deploy support`.
  Письмо приходит с темой `[Daily #НОМЕР] Категория: ...`.
- **Ответы пользователям в стиле Daily**: кнопки в письме-обращении открывают
  `https://dailyplannerai.site/support-reply.html` с шаблоном под категорию. Там правка текста,
  предпросмотр и «Отправить пользователю»: письмо уходит через Resend с маскотом и цитатой обращения,
  ответ пользователя приходит на SUPPORT_TO. Ссылка подписана (HMAC), без неё страница не откроет
  обращение. Нужно: миграция `20261220130000_support_replies.sql` (`npx supabase db push --remote`),
  деплой `support`, выкладка лендинга (страница `landing/support-reply.html` + `support-reply.js`).
  Тексты шаблонов: `supabase/functions/support/templates.ts`, вид письма: `supabase/functions/support/email.ts`.

### Тексты для страницы

Английское описание, промотекст и «Что нового»: `docs/app-store/description.en.md`.

## 6. Перед отправкой на ревью

- [ ] Версия 1.1.0: миграция `20261226120000_day_rescues.sql`, затем деплой `plan-day`; политика с пунктом «Календарь» выложена на сайт.
- [ ] Календарь: встречи Google и Outlook видны в «Сегодня», без дублей; через неделю всё ещё видны; отказ в доступе показан.
- [ ] «День сломался» и «Разложить день»: встречи не сдвигаются, до «Применить» ничего не меняется, «Отменить план» возвращает всё.
- [ ] Лимиты на сервере совпадают с текстом экрана Pro: 5 разборов в день, 3 пересборки (`src/features/account/limits.ts`).
- [ ] Сборка из TestFlight: вход по почте и через Apple, покупка в песочнице, «Восстановить покупки».
- [ ] Согласие на ИИ появляется перед первым сообщением ассистенту, диктовкой и разбором фразы; «Не сейчас» ничего не отправляет.
- [ ] Удаление аккаунта работает.
- [ ] Синхронизация: два устройства с одним аккаунтом Pro; правка на одном появляется на другом;
      одновременная правка одной задачи оставляет более позднюю; удаление доходит.
- [ ] Виджет «Сегодня»: задачи видны, галочка отмечает задачу (iOS 17+), после открытия приложения
      задача выполнена и напоминание о ней снято; «+» и микрофон открывают добавление.
- [ ] Siri: «Add a task in Daily» и Shortcuts «Dictate Task»; кнопка Action на iPhone 15 Pro+.
- [ ] «Поделиться» → Daily из Safari и Заметок: текст попадает в поле новой задачи.
- [ ] Напоминание приходит во время включённого «Фокуса»; переключатель в Настройках это отключает.
- [ ] Напоминания приходят на закрытое приложение.
- [ ] Ящик hello@dailyplannerai.site принимает почту.
- [ ] Иконка: сейчас собрана из маскота (assets/images/icon.png, 1024×1024). Лучше заменить версией от дизайнера в высоком разрешении.
