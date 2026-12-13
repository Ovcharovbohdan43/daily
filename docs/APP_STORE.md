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

## 2. Apple Developer и App Store Connect

1. Оплатить Apple Developer Program.
2. Первая сборка сама зарегистрирует bundle ID `com.dailyplanner.app`, включит Sign in with Apple и
   создаст сертификаты: `npx eas-cli@latest build --platform ios --profile production`.
3. В App Store Connect создать приложение с этим bundle ID. Основной язык: русский, добавить английский.
4. **Подписки**: группа «Daily Pro», месячная и годовая (ID как в RevenueCat), цены, локализованные
   названия и описания, скриншот пейвола для ревью.
5. **Agreements, Tax, and Banking**: подписать Paid Apps Agreement, иначе покупки не работают даже в TestFlight.

## 3. RevenueCat

1. Добавить iOS-приложение (bundle ID `com.dailyplanner.app`), загрузить In-App Purchase Key из App Store Connect.
2. Завести продукты, entitlement `pro` и offering, как в тестовом магазине.
3. Публичный ключ `appl_...` → шаг 1 (`eas env:create`) и в `.env` для локальных сборок.

## 4. Supabase: вход через Apple

Authentication → Providers → Apple: включить, в **Client IDs** добавить `com.dailyplanner.app`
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
- **User Content → Other User Content** (текст запросов, задачи для ответа): App Functionality (ассистент; не хранится).
- **Usage Data → Product Interaction**: App Functionality (счётчики ИИ-запросов для лимитов).

Tracking: **No**. Задачи, фото и память лежат только на телефоне и в ярлык не попадают.

### Заметки для ревьюера (App Review Information)

- Демо-аккаунт: создать в приложении по почте (например `review@dailyplannerai.site`), выдать Pro
  командой `npm run pro` и указать логин и пароль в App Store Connect.
- Текст заметки:
  > Daily is a planner. Tasks are stored on the device. The AI assistant and dictation require an
  > account and ask for permission before any data is sent to Anthropic (Claude) and OpenAI (speech
  > recognition); this can be withdrawn in Settings → About → AI features. The demo account has Pro.
  > Account deletion: Settings → Account → Delete account.

## 6. Перед отправкой на ревью

- [ ] Сборка из TestFlight: вход по почте и через Apple, покупка в песочнице, «Восстановить покупки».
- [ ] Согласие на ИИ появляется перед первым сообщением ассистенту, диктовкой и разбором фразы; «Не сейчас» ничего не отправляет.
- [ ] Удаление аккаунта работает.
- [ ] Напоминания приходят на закрытое приложение.
- [ ] Ящик hello@dailyplannerai.site принимает почту.
- [ ] Иконка: сейчас собрана из маскота (assets/images/icon.png, 1024×1024). Лучше заменить версией от дизайнера в высоком разрешении.
