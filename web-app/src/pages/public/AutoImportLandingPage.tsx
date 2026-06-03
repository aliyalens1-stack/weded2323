// Ε.4 — Auto-Import: public landing page
// Reads /api/auto-import/catalogue (public) to render dynamic source-country chips.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Globe, ShieldCheck, Truck, FileCheck, ChevronRight } from 'lucide-react';

interface Catalogue {
  sourceCountries: string[];
  destinationCountries: string[];
  timelines: string[];
}

const TIMELINE_LABEL: Record<string, string> = {
  asap: 'Как можно скорее',
  '1_month': '1 месяц',
  '2_3_months': '2–3 месяца',
  flexible: 'Гибко',
};

export default function AutoImportLandingPage() {
  const [cat, setCat] = useState<Catalogue | null>(null);
  useEffect(() => {
    fetch('/api/auto-import/catalogue')
      .then((r) => r.json())
      .then((d) => setCat(d))
      .catch(() => setCat({ sourceCountries: [], destinationCountries: [], timelines: [] }));
  }, []);

  return (
    <div className="bg-[var(--bg)]" data-testid="auto-import-landing">
      {/* Hero */}
      <section className="border-b border-[var(--border)] bg-white">
        <div className="mx-auto max-w-5xl px-4 md:px-6 py-16">
          <div className="grid md:grid-cols-2 gap-10 items-center">
            <div>
              <span className="inline-block text-xs uppercase font-bold tracking-wider text-[var(--primary-h)] mb-3">
                / Auto Import Concierge /
              </span>
              <h1 className="text-4xl md:text-5xl font-extrabold leading-tight mb-4">
                Привезём авто из ЕС <br />
                <span className="text-[var(--primary-h)]">под ключ.</span>
              </h1>
              <p className="text-base text-[var(--text-2)] mb-6">
                От поиска подходящих кандидатов и предпокупочного осмотра — до
                таможни и доставки в ваш город. Прозрачные расчёты, фиксированная
                стоимость сервиса, контроль на каждом этапе.
              </p>
              <Link
                to="/account/auto-import/new"
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] text-black font-bold px-6 py-3 hover:bg-[var(--primary-h)] transition"
                data-testid="auto-import-cta"
              >
                Оставить заявку <ChevronRight size={18} />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3" data-testid="auto-import-features">
              <Feature icon={<Globe size={20} />} title="6 стран-источников" body="Германия, Польша, Литва, Эстония, Чехия, Нидерланды" />
              <Feature icon={<ShieldCheck size={20} />} title="60-точечный осмотр" body="TÜV-style на месте, до сделки" />
              <Feature icon={<FileCheck size={20} />} title="Таможня" body="Расчёт пошлин и оформление" />
              <Feature icon={<Truck size={20} />} title="Доставка" body="До вашего города" />
            </div>
          </div>
        </div>
      </section>

      {/* Stages */}
      <section className="mx-auto max-w-5xl px-4 md:px-6 py-12">
        <h2 className="text-2xl font-extrabold mb-6">Как это работает</h2>
        <div className="grid md:grid-cols-4 gap-3" data-testid="auto-import-stages">
          {[
            { n: 1, t: 'Заявка', d: 'Опишите бюджет и желаемый автомобиль' },
            { n: 2, t: 'Кандидаты', d: 'Подбираем 3–5 вариантов на рынке ЕС' },
            { n: 3, t: 'Осмотр', d: 'TÜV-style проверка перед покупкой' },
            { n: 4, t: 'Доставка', d: 'Покупка + таможня + ваш город' },
          ].map((s) => (
            <div key={s.n} className="rounded-2xl border border-[var(--border)] bg-white p-5">
              <div className="text-xs font-bold text-[var(--primary-h)] mb-2">ЭТАП {s.n}</div>
              <div className="text-base font-extrabold mb-1">{s.t}</div>
              <div className="text-sm text-[var(--text-2)]">{s.d}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Catalogue */}
      {cat && cat.sourceCountries.length > 0 && (
        <section className="mx-auto max-w-5xl px-4 md:px-6 py-12 border-t border-[var(--border)]">
          <h2 className="text-2xl font-extrabold mb-4">Откуда возим</h2>
          <div className="flex flex-wrap gap-2 mb-6" data-testid="auto-import-source-chips">
            {cat.sourceCountries.map((c) => (
              <span key={c} className="px-3 py-1.5 rounded-full bg-[var(--bg-soft)] text-sm font-bold uppercase">
                {c}
              </span>
            ))}
          </div>
          <h3 className="text-lg font-extrabold mb-2 mt-6">Сроки</h3>
          <div className="flex flex-wrap gap-2" data-testid="auto-import-timelines">
            {cat.timelines.map((t) => (
              <span key={t} className="px-3 py-1.5 rounded-full bg-[var(--bg-soft)] text-sm">
                {TIMELINE_LABEL[t] || t}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Feature({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="text-[var(--primary-h)] mb-2">{icon}</div>
      <div className="text-sm font-extrabold mb-1">{title}</div>
      <div className="text-xs text-[var(--text-2)]">{body}</div>
    </div>
  );
}
