/**
 * Texts of the auth e-mails: the only place to edit them. `npm run emails:build` turns these into
 * supabase/templates/*.html (Go templates for Supabase Auth); never edit those files by hand.
 *
 * Every e-mail comes in Russian and English. Russian goes to users whose metadata has
 * `locale = ru` (the app sends it at sign-up); everyone else, including Apple sign-ins without
 * metadata, gets English.
 */

export type Lang = 'ru' | 'en';

export interface EmailText {
  /** Hidden first line: what Mail and the iOS notification show next to the subject. */
  preheader: string;
  title: string;
  lead: string;
  /** Under the code box (or under the lead when the e-mail has no code). */
  note: string;
  /** Footer line; `{{ .Email }}` is filled in by Supabase. */
  footer: string;
}

export interface EmailTemplate {
  /** File name in supabase/templates and the key in config.toml. */
  file: string;
  /** Shows the 6-digit `{{ .Token }}` in a big box. */
  code: boolean;
  /** Picture at the top. */
  image: EmailImage;
  /** Supabase subject. Variables work there ({{ .Token }}), conditionals are not documented, so it is bilingual. */
  subject: string;
  text: Record<Lang, EmailText>;
}

export interface EmailImage {
  /** File in supabase/email-assets, uploaded to the public bucket `email` under the same name. */
  file: string;
  /** Size shown in the e-mail; the file is twice as large for sharp screens. */
  width: number;
  height: number;
}

/** Public bucket `email` (migration 20261216120000_email_assets.sql). */
export const ASSETS_URL = 'https://pcrlfulofryrayvywbzl.supabase.co/storage/v1/object/public/email';

/** Daily waving: the general picture. */
const MASCOT: EmailImage = { file: 'mascot.png', width: 140, height: 175 };
/** Daily running with an envelope: for e-mails that bring a code. */
const MAIL: EmailImage = { file: 'mascot-mail.png', width: 220, height: 196 };

const footer: Record<Lang, string> = {
  ru: 'Daily, ежедневник с ассистентом. Письмо отправлено на {{ .Email }}.',
  en: 'Daily, the planner with an assistant. Sent to {{ .Email }}.',
};

export const TEMPLATES: EmailTemplate[] = [
  {
    file: 'confirmation',
    code: true,
    image: MAIL,
    subject: '{{ .Token }} is your Daily code / ваш код Daily',
    text: {
      ru: {
        preheader: 'Код подтверждения: {{ .Token }}. Действует 1 час.',
        title: 'Подтвердите почту',
        lead: 'Гав! Это Дейли. Введите этот код в приложении, чтобы закончить регистрацию:',
        note: 'Код действует 1 час. Если вы не создавали аккаунт в Daily, просто проигнорируйте это письмо.',
        footer: footer.ru,
      },
      en: {
        preheader: 'Your code: {{ .Token }}. It works for 1 hour.',
        title: 'Confirm your e-mail',
        lead: 'Woof! Daily here. Enter this code in the app to finish signing up:',
        note: 'The code works for 1 hour. If you did not sign up for Daily, just ignore this e-mail.',
        footer: footer.en,
      },
    },
  },
  {
    file: 'recovery',
    code: true,
    image: MAIL,
    subject: '{{ .Token }} to reset your Daily password / смена пароля',
    text: {
      ru: {
        preheader: 'Код для смены пароля: {{ .Token }}. Действует 1 час.',
        title: 'Смена пароля',
        lead: 'Введите этот код в приложении и придумайте новый пароль:',
        note: 'Код действует 1 час. Если вы не просили сменить пароль, проигнорируйте письмо: пароль останется прежним.',
        footer: footer.ru,
      },
      en: {
        preheader: 'Your password reset code: {{ .Token }}. It works for 1 hour.',
        title: 'Reset your password',
        lead: 'Enter this code in the app and choose a new password:',
        note: 'The code works for 1 hour. If you did not ask to reset your password, ignore this e-mail; it stays the same.',
        footer: footer.en,
      },
    },
  },
  {
    // Security notification after «Забыли пароль?» → new password (config: auth.email.notification.password_changed).
    file: 'password_changed',
    code: false,
    image: MASCOT,
    subject: 'Your Daily password was changed / Пароль Daily изменён',
    text: {
      ru: {
        preheader: 'Пароль от вашего аккаунта Daily только что изменили.',
        title: 'Пароль изменён',
        lead: 'Пароль от вашего аккаунта Daily только что изменили. Если это были вы, всё в порядке, ничего делать не нужно.',
        note: 'Если вы не меняли пароль, откройте Daily, нажмите «Забыли пароль?» на экране входа и задайте новый.',
        footer: footer.ru,
      },
      en: {
        preheader: 'The password of your Daily account was just changed.',
        title: 'Password changed',
        lead: 'The password of your Daily account was just changed. If it was you, all is well, nothing to do.',
        note: 'If you did not change it, open Daily, tap “Forgot password?” on the sign-in screen and set a new one.',
        footer: footer.en,
      },
    },
  },
];
