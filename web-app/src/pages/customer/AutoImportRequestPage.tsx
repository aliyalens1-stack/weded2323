// Ε.4 — Auto-Import: customer concierge request form
// POST /api/auto-import/requests (auth required). Reads catalogue for selects.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Send, CheckCircle2 } from 'lucide-react';

interface Catalogue {
  bodyTypes: string[];
  fuelTypes: string[];
  transmissions: string[];
  timelines: string[];
  sourceCountries: string[];
  destinationCountries: string[];
}

const TIMELINE_LABEL: Record<string, string> = {
  asap: 'Как можно скорее',
  '1_month': '1 месяц',
  '2_3_months': '2–3 месяца',
  flexible: 'Гибко',
};

export default function AutoImportRequestPage() {
  const nav = useNavigate();
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [yearFrom, setYearFrom] = useState<number | ''>(2018);
  const [yearTo, setYearTo] = useState<number | ''>(2023);
  const [bodyType, setBodyType] = useState('');
  const [fuel, setFuel] = useState('');
  const [maxBudget, setMaxBudget] = useState<number | ''>(20000);
  const [fromCountries, setFromCountries] = useState<string[]>([]);
  const [toCountry, setToCountry] = useState('DE');
  const [toCity, setToCity] = useState('');
  const [timeline, setTimeline] = useState('flexible');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    fetch('/api/auto-import/catalogue')
      .then((r) => r.json())
      .then((d: Catalogue) => {
        setCat(d);
        if (d.sourceCountries.length) setFromCountries([d.sourceCountries[0]]);
        if (d.destinationCountries.length) setToCountry(d.destinationCountries[0]);
      });
  }, []);

  const toggleSource = (c: string) => {
    setFromCountries((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
    );
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!toCity.trim()) {
      setError('Укажите город доставки');
      return;
    }
    if (!phone.trim()) {
      setError('Укажите телефон для связи');
      return;
    }
    if (!maxBudget) {
      setError('Укажите максимальный бюджет');
      return;
    }
    setSubmitting(true);
    try {
      const token = localStorage.getItem('token') || '';
      const res = await fetch('/api/auto-import/requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          car: {
            make: make || null,
            model: model || null,
            yearFrom: yearFrom || null,
            yearTo: yearTo || null,
            bodyType: bodyType || null,
            fuel: fuel || null,
          },
          route: {
            fromCountries,
            toCountry,
            toCity,
          },
          budget: {
            currency: 'EUR',
            max: Number(maxBudget),
            includeFees: true,
          },
          timeline,
          notes: notes || null,
          contact: {
            phone,
            preferredChannel: 'chat',
          },
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.message || `HTTP ${res.status}`);
      }
      const d = await res.json();
      const rid = d.id || d.request?.id;
      nav(`/account/auto-import/${rid}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (!cat) {
    return (
      <div className="mx-auto max-w-3xl px-4 md:px-6 py-10 text-center">
        <Loader2 size={28} className="mx-auto animate-spin text-[var(--primary-h)]" />
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="mx-auto max-w-3xl px-4 md:px-6 py-10 grid gap-6"
      data-testid="auto-import-form"
    >
      <header>
        <h1 className="text-3xl font-extrabold mb-2">Заявка на привоз из ЕС</h1>
        <p className="text-sm text-[var(--text-2)]">
          Заполните бриф — менеджер свяжется в течение 24 часов и подберёт 3–5
          кандидатов с подробными расчётами.
        </p>
      </header>

      <section className="rounded-2xl border border-[var(--border)] bg-white p-5 grid gap-4">
        <h2 className="text-lg font-extrabold">Автомобиль</h2>
        <div className="grid md:grid-cols-2 gap-3">
          <Field label="Марка"><input value={make} onChange={(e) => setMake(e.target.value)} placeholder="BMW" className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-make" /></Field>
          <Field label="Модель"><input value={model} onChange={(e) => setModel(e.target.value)} placeholder="320d Touring" className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-model" /></Field>
          <Field label="Год от"><input type="number" value={yearFrom} onChange={(e) => setYearFrom(e.target.value ? Number(e.target.value) : '')} min={1990} max={2099} className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-year-from" /></Field>
          <Field label="Год до"><input type="number" value={yearTo} onChange={(e) => setYearTo(e.target.value ? Number(e.target.value) : '')} min={1990} max={2099} className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-year-to" /></Field>
          <Field label="Кузов">
            <select value={bodyType} onChange={(e) => setBodyType(e.target.value)} className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-body">
              <option value="">любой</option>
              {cat.bodyTypes.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </Field>
          <Field label="Топливо">
            <select value={fuel} onChange={(e) => setFuel(e.target.value)} className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-fuel">
              <option value="">любое</option>
              {cat.fuelTypes.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </Field>
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--border)] bg-white p-5 grid gap-4">
        <h2 className="text-lg font-extrabold">Откуда → куда</h2>
        <Field label="Страны источники (можно несколько)">
          <div className="flex flex-wrap gap-2" data-testid="ai-source-chips">
            {cat.sourceCountries.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => toggleSource(c)}
                className={`px-3 py-1.5 rounded-full text-sm font-bold uppercase border ${
                  fromCountries.includes(c)
                    ? 'bg-[var(--primary)] text-black border-[var(--primary)]'
                    : 'bg-white text-[var(--text-2)] border-[var(--border)]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </Field>
        <div className="grid md:grid-cols-2 gap-3">
          <Field label="Страна доставки">
            <select value={toCountry} onChange={(e) => setToCountry(e.target.value)} className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-to-country">
              {cat.destinationCountries.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Город *"><input value={toCity} onChange={(e) => setToCity(e.target.value)} placeholder="Berlin" className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-to-city" /></Field>
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--border)] bg-white p-5 grid gap-4">
        <h2 className="text-lg font-extrabold">Бюджет и сроки</h2>
        <div className="grid md:grid-cols-2 gap-3">
          <Field label="Бюджет до, EUR *"><input type="number" value={maxBudget} onChange={(e) => setMaxBudget(e.target.value ? Number(e.target.value) : '')} min={500} className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-budget" /></Field>
          <Field label="Сроки">
            <select value={timeline} onChange={(e) => setTimeline(e.target.value)} className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-timeline">
              {cat.timelines.map((t) => <option key={t} value={t}>{TIMELINE_LABEL[t] || t}</option>)}
            </select>
          </Field>
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--border)] bg-white p-5 grid gap-4">
        <h2 className="text-lg font-extrabold">Контакт</h2>
        <Field label="Телефон *"><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+49 ..." className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-phone" /></Field>
        <Field label="Комментарий"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Пожелания к комплектации, ссылки на интересные объявления и т.д." rows={3} className="w-full rounded-xl border border-[var(--border)] px-3 py-2" data-testid="ai-notes" /></Field>
      </section>

      {error && (
        <div className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)] px-4 py-3 text-sm font-bold" data-testid="ai-error">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--primary)] text-black font-bold px-6 py-3 hover:bg-[var(--primary-h)] disabled:opacity-50 transition"
        data-testid="ai-submit"
      >
        {submitting ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
        Отправить заявку
      </button>

      <div className="text-xs text-[var(--text-2)] text-center inline-flex items-center justify-center gap-1">
        <CheckCircle2 size={14} className="text-green-600" /> Бесплатная консультация. Услуга оплачивается только после выбора авто.
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-bold uppercase text-[var(--text-2)] mb-1">{label}</span>
      {children}
    </label>
  );
}
