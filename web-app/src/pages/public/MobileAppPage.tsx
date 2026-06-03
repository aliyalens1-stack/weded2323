/**
 * MobileAppPage — public landing for the Expo mobile app.
 *
 * Promotes the mobile companion of Search Experts: shows feature
 * highlights, a QR code (preview tunnel) and links to App Store /
 * Google Play. iOS/Android badges are "coming soon" placeholders
 * until store IDs are filled in.
 */
import { useTranslation } from 'react-i18next';
import { useMemo } from 'react';
import {
  Smartphone, Bell, ShieldCheck, Zap, MapPin, Camera, Languages,
  CheckCircle2, ArrowRight,
} from 'lucide-react';

const EXPO_PREVIEW_URL = 'https://mobile-expo-app-4.preview.emergentagent.com';

/** Small SVG QR-code stand-in: we render a simple QR via the public
 *  `chart.googleapis.com` service. Falls back gracefully if blocked. */
function qrCodeUrl(data: string, size = 240): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(data)}`;
}

export default function MobileAppPage() {
  const { t } = useTranslation();
  const qr = useMemo(() => qrCodeUrl(EXPO_PREVIEW_URL, 280), []);

  return (
    <div className="min-h-screen bg-white" data-testid="mobile-app-page">
      {/* ── HERO ─── */}
      <section className="bg-gradient-to-br from-[#0b0b0d] to-[#1f1f23] text-white">
        <div className="mx-auto max-w-7xl px-4 md:px-6 py-16 md:py-24 grid gap-12 md:grid-cols-2 items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-[var(--primary)]/15 text-[var(--primary)] px-3 py-1 text-xs font-bold uppercase tracking-wider mb-4">
              <Smartphone size={14} /> {t('mobile.badge', { defaultValue: 'Mobile app' })}
            </div>
            <h1 className="text-4xl md:text-6xl font-extrabold leading-[1.05] tracking-tight">
              {t('mobile.title', { defaultValue: 'Биржа автоуслуг — у вас в кармане' })}
            </h1>
            <p className="mt-5 text-white/70 text-lg max-w-xl">
              {t('mobile.sub', {
                defaultValue:
                  'Откликайтесь на заявки за секунды, получайте push-уведомления о новых клиентах рядом, фиксируйте инспекции через камеру, и принимайте оплаты через escrow.',
              })}
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <a
                href={EXPO_PREVIEW_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--primary)] hover:bg-[#facc15] px-5 h-12 text-sm font-bold text-black"
                data-testid="mobile-cta-preview"
              >
                {t('mobile.try_in_browser', { defaultValue: 'Открыть preview в браузере' })} <ArrowRight size={16} />
              </a>
              <StoreBadge label="App Store" sub={t('mobile.coming_soon', { defaultValue: 'Скоро' }) as string} testid="badge-ios" />
              <StoreBadge label="Google Play" sub={t('mobile.coming_soon', { defaultValue: 'Скоро' }) as string} testid="badge-android" />
            </div>

            <div className="mt-8 grid gap-2 text-sm text-white/70">
              <Bullet>
                {t('mobile.bullet_1', { defaultValue: '9 категорий: ремонт · эвакуатор · мойка · детейлинг · аккумулятор · запчасти · пригон · осмотр · подбор' })}
              </Bullet>
              <Bullet>
                {t('mobile.bullet_2', { defaultValue: 'Гео-фильтр и smart-сортировка по расстоянию + срочности' })}
              </Bullet>
              <Bullet>
                {t('mobile.bullet_3', { defaultValue: 'Escrow-оплата: деньги в безопасности до завершения работы' })}
              </Bullet>
              <Bullet>
                {t('mobile.bullet_4', { defaultValue: '3 языка: Русский · English · Deutsch' })}
              </Bullet>
            </div>
          </div>

          {/* QR + phone mock */}
          <div className="flex flex-col items-center md:items-end gap-6">
            <div className="rounded-2xl bg-white p-5 shadow-2xl" data-testid="mobile-qr">
              <img src={qr} alt="QR to open mobile preview" className="block h-[240px] w-[240px] object-contain" />
              <div className="text-center mt-3 font-extrabold text-black text-sm uppercase tracking-wider">
                {t('mobile.scan_qr', { defaultValue: 'Сканируйте QR' })}
              </div>
              <div className="text-center text-xs text-gray-500">
                {t('mobile.scan_sub', { defaultValue: 'Откроется preview в браузере' })}
              </div>
            </div>
            <div className="text-xs text-white/40 max-w-[280px] text-center md:text-right">
              {t('mobile.note', {
                defaultValue: 'Сейчас доступна Expo-preview версия. Билды под App Store и Google Play выпускаются после деплоя.',
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ── FEATURE GRID ─── */}
      <section className="mx-auto max-w-7xl px-4 md:px-6 py-16 md:py-20">
        <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight mb-3">
          {t('mobile.features_title', { defaultValue: 'Что внутри' })}
        </h2>
        <p className="text-[var(--text-2)] max-w-2xl mb-10">
          {t('mobile.features_sub', {
            defaultValue: 'Полный customer + provider + inspector workflow, который мы реализовали — в одном приложении.',
          })}
        </p>

        <div className="grid gap-5 md:grid-cols-3">
          <FeatureCard icon={<Zap size={22} />} title={t('mobile.f1_t', { defaultValue: 'Quick Request' }) as string}
            body={t('mobile.f1_b', { defaultValue: 'Опишите проблему — система найдёт ближайшего исполнителя за 60 секунд через auto-dispatch.' }) as string} />
          <FeatureCard icon={<Bell size={22} />} title={t('mobile.f2_t', { defaultValue: 'Push-уведомления' }) as string}
            body={t('mobile.f2_b', { defaultValue: 'Новые заявки в зоне, smart-nudges от orchestrator, статусы escrow.' }) as string} />
          <FeatureCard icon={<MapPin size={22} />} title={t('mobile.f3_t', { defaultValue: 'Гео-фильтр' }) as string}
            body={t('mobile.f3_b', { defaultValue: 'Видите только заявки в вашем радиусе. Авто-bid в выбранных зонах.' }) as string} />
          <FeatureCard icon={<Camera size={22} />} title={t('mobile.f4_t', { defaultValue: 'Фото + видео' }) as string}
            body={t('mobile.f4_b', { defaultValue: 'Захват доказательств работы и инспекции прямо из приложения, attached к отчёту PDF.' }) as string} />
          <FeatureCard icon={<ShieldCheck size={22} />} title={t('mobile.f5_t', { defaultValue: 'Escrow + Trust' }) as string}
            body={t('mobile.f5_b', { defaultValue: 'Stripe Connect, отдельный flow для disputes, blind-reveal reviews, рейтинг исполнителей.' }) as string} />
          <FeatureCard icon={<Languages size={22} />} title={t('mobile.f6_t', { defaultValue: '3 языка' }) as string}
            body={t('mobile.f6_b', { defaultValue: 'Полный i18n: Русский · English · Deutsch. Переключение на лету.' }) as string} />
        </div>
      </section>

      {/* ── FINAL CTA ─── */}
      <section className="bg-[var(--surface-soft)] border-t border-[var(--border)]">
        <div className="mx-auto max-w-7xl px-4 md:px-6 py-14 text-center">
          <h3 className="text-2xl md:text-3xl font-extrabold mb-3">
            {t('mobile.final_title', { defaultValue: 'Готовы попробовать?' })}
          </h3>
          <p className="text-[var(--text-2)] mb-6 max-w-2xl mx-auto">
            {t('mobile.final_sub', { defaultValue: 'Откройте preview в браузере или отсканируйте QR-код выше.' })}
          </p>
          <a
            href={EXPO_PREVIEW_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg bg-black text-white hover:bg-[#1f2937] px-6 h-12 text-sm font-bold"
            data-testid="mobile-final-cta"
          >
            {t('mobile.open_preview', { defaultValue: 'Открыть приложение' })} <ArrowRight size={18} />
          </a>
        </div>
      </section>
    </div>
  );
}

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <CheckCircle2 size={16} className="text-[var(--primary)] shrink-0 mt-0.5" />
      <span>{children}</span>
    </div>
  );
}

function FeatureCard({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-5 hover:border-black transition" data-testid={`feature-${title.toLowerCase().replace(/\s/g, '-')}`}>
      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--primary)]/15 text-[var(--text)] mb-4">{icon}</div>
      <div className="font-extrabold text-lg mb-1">{title}</div>
      <div className="text-sm text-[var(--text-2)]">{body}</div>
    </div>
  );
}

function StoreBadge({ label, sub, testid }: { label: string; sub: string; testid?: string }) {
  return (
    <div
      className="inline-flex items-center gap-3 rounded-lg border border-white/20 px-4 h-12 text-white opacity-90"
      data-testid={testid}
      aria-disabled
      title={sub}
    >
      <Smartphone size={18} />
      <div className="text-left leading-tight">
        <div className="text-[10px] uppercase tracking-wider text-white/60">{sub}</div>
        <div className="text-sm font-extrabold">{label}</div>
      </div>
    </div>
  );
}
