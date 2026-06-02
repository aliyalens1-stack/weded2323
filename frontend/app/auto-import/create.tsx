/**
 * Auto-Import — Concierge EU→Post-Soviet car import request form.
 *
 * Multi-step (3 stages):
 *   1. Car spec    — what to bring (make, model, year, body, fuel, KM, budget)
 *   2. Route       — where from (EU multi-select) & where to (country + city)
 *   3. Contact     — phone/telegram + timeline + reference links + notes
 *
 * After submit → redirect to /auto-import/[id] (request details with stage tracker).
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Alert,
  ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { useThemeContext } from '../../src/context/ThemeContext';
import {
  AutoImport, COUNTRY_FLAG, COUNTRY_NAME_RU,
  type CarSpec, type Catalogue, type Timeline,
} from '../../src/services/autoImport';

type Step = 1 | 2 | 3;

export default function AutoImportCreateScreen() {
  const { colors } = useThemeContext();
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // ── Form state (lifted across steps) ─────────────────────────────────────
  const [car, setCar] = useState<CarSpec>({
    make: '', model: '', yearFrom: undefined, yearTo: undefined,
    bodyType: undefined, fuel: 'any', transmission: 'any', maxMileageKm: undefined,
  });
  const [budgetMax, setBudgetMax] = useState<string>('');
  const [budgetMin, setBudgetMin] = useState<string>('');
  const [fromCountries, setFromCountries] = useState<string[]>(['DE']);
  const [toCountry, setToCountry] = useState<string>('UA');
  const [toCity, setToCity] = useState<string>('');
  const [toAddress, setToAddress] = useState<string>('');
  const [timeline, setTimeline] = useState<Timeline>('flexible');
  const [phone, setPhone] = useState<string>('');
  const [telegram, setTelegram] = useState<string>('');
  const [channel, setChannel] = useState<'chat' | 'phone' | 'telegram'>('chat');
  const [referenceLinks, setReferenceLinks] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  useEffect(() => {
    AutoImport.catalogue().then(setCatalogue).catch(() => setCatalogue({
      stages: [], bodyTypes: ['sedan','wagon','suv','coupe','hatchback','minivan','pickup','convertible','other'],
      fuelTypes: ['petrol','diesel','hybrid','phev','electric','any'],
      transmissions: ['manual','auto','any'], timelines: ['asap','1_month','2_3_months','flexible'],
      sourceCountries: ['DE','NL','BE','FR','IT','ES','AT','CZ','PL','SE','DK','FI','IE','PT','CH','LU','GB'],
      destinationCountries: ['UA','BY','MD','GE','AM','AZ','KZ','BG','RO','RS','LT','LV','EE','PL'],
    }));
  }, []);

  // ── Validation ───────────────────────────────────────────────────────────
  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    if (step >= 1) {
      if (!car.make && !car.model) e.car = 'Укажите марку или модель';
      const bMax = parseInt(budgetMax, 10);
      if (!bMax || bMax < 500) e.budget = 'Бюджет от €500';
    }
    if (step >= 2) {
      if (!fromCountries.length) e.from = 'Выберите страну отправления';
      if (!toCountry) e.to = 'Выберите страну назначения';
      if (!toCity.trim()) e.toCity = 'Укажите город';
    }
    if (step >= 3) {
      if (!phone.trim()) e.phone = 'Укажите телефон';
    }
    return e;
  }, [step, car, budgetMax, fromCountries, toCountry, toCity, phone]);

  const canProceed = Object.keys(errors).length === 0;

  // ── Submit ───────────────────────────────────────────────────────────────
  const onSubmit = async () => {
    if (!canProceed) return;
    setSubmitting(true);
    try {
      const links = referenceLinks.split(/\s+/).map(s => s.trim()).filter(Boolean).slice(0, 8);
      const result = await AutoImport.create({
        car: {
          make: car.make?.trim() || undefined,
          model: car.model?.trim() || undefined,
          yearFrom: car.yearFrom, yearTo: car.yearTo,
          bodyType: car.bodyType, fuel: car.fuel, transmission: car.transmission,
          maxMileageKm: car.maxMileageKm,
        },
        route: {
          fromCountries,
          toCountry,
          toCity: toCity.trim(),
          toAddress: toAddress.trim() || undefined,
        },
        budget: {
          currency: 'EUR',
          min: budgetMin ? parseInt(budgetMin, 10) : undefined,
          max: parseInt(budgetMax, 10),
          includeFees: true,
        },
        timeline,
        referenceLinks: links,
        notes: notes.trim() || undefined,
        contact: {
          phone: phone.trim(),
          telegram: telegram.trim() || undefined,
          preferredChannel: channel,
        },
      });
      router.replace(`/auto-import/${result.id}` as any);
    } catch (err: any) {
      Alert.alert('Ошибка', err?.response?.data?.detail || err?.message || 'Не удалось создать заявку');
    } finally {
      setSubmitting(false);
    }
  };

  if (!catalogue) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
        <ActivityIndicator style={{ marginTop: 100 }} color={colors.primary} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} testID="ai-back">
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Пригон / Импорт</Text>
          <Text style={[styles.headerSub, { color: colors.textSecondary }]}>
            Шаг {step} из 3 · {step === 1 ? 'Какое авто' : step === 2 ? 'Куда привезти' : 'Контакты'}
          </Text>
        </View>
      </View>

      {/* Progress dots */}
      <View style={styles.progressRow}>
        {[1, 2, 3].map((n) => (
          <View
            key={n}
            style={[
              styles.progressDot,
              { backgroundColor: n <= step ? colors.primary : colors.border },
            ]}
          />
        ))}
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 60 : 0}
      >
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
        >
          {step === 1 && (
            <Step1Car
              colors={colors}
              car={car} setCar={setCar}
              budgetMin={budgetMin} setBudgetMin={setBudgetMin}
              budgetMax={budgetMax} setBudgetMax={setBudgetMax}
              bodyTypes={catalogue.bodyTypes}
              fuelTypes={catalogue.fuelTypes}
              transmissions={catalogue.transmissions}
              errors={errors}
            />
          )}
          {step === 2 && (
            <Step2Route
              colors={colors}
              sourceCountries={catalogue.sourceCountries}
              destCountries={catalogue.destinationCountries}
              fromCountries={fromCountries} setFromCountries={setFromCountries}
              toCountry={toCountry} setToCountry={setToCountry}
              toCity={toCity} setToCity={setToCity}
              toAddress={toAddress} setToAddress={setToAddress}
              errors={errors}
            />
          )}
          {step === 3 && (
            <Step3Contact
              colors={colors}
              timeline={timeline} setTimeline={setTimeline}
              phone={phone} setPhone={setPhone}
              telegram={telegram} setTelegram={setTelegram}
              channel={channel} setChannel={setChannel}
              referenceLinks={referenceLinks} setReferenceLinks={setReferenceLinks}
              notes={notes} setNotes={setNotes}
              errors={errors}
            />
          )}
        </ScrollView>

        {/* Footer actions */}
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
          {step > 1 && (
            <TouchableOpacity
              testID="ai-prev"
              style={[styles.btnSecondary, { borderColor: colors.border }]}
              onPress={() => setStep((s) => (s - 1) as Step)}
            >
              <Text style={[styles.btnSecondaryText, { color: colors.text }]}>Назад</Text>
            </TouchableOpacity>
          )}
          {step < 3 ? (
            <TouchableOpacity
              testID="ai-next"
              style={[styles.btnPrimary, { backgroundColor: canProceed ? colors.primary : colors.border }]}
              disabled={!canProceed}
              onPress={() => setStep((s) => (s + 1) as Step)}
            >
              <Text style={styles.btnPrimaryText}>Продолжить</Text>
              <Ionicons name="arrow-forward" size={18} color="#000" />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              testID="ai-submit"
              style={[styles.btnPrimary, { backgroundColor: canProceed && !submitting ? colors.primary : colors.border }]}
              disabled={!canProceed || submitting}
              onPress={onSubmit}
            >
              {submitting ? (
                <ActivityIndicator color="#000" />
              ) : (
                <>
                  <Ionicons name="rocket" size={18} color="#000" />
                  <Text style={styles.btnPrimaryText}>Отправить заявку</Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}


// ════════════════════════════════════════════════════════════════════════════
// Step 1 — Car spec + budget
// ════════════════════════════════════════════════════════════════════════════
function Step1Car({
  colors, car, setCar, budgetMin, setBudgetMin, budgetMax, setBudgetMax,
  bodyTypes, fuelTypes, transmissions, errors,
}: any) {
  const bodyLabels: Record<string, string> = {
    sedan: 'Седан', wagon: 'Универсал', suv: 'SUV', coupe: 'Купе',
    hatchback: 'Хэтчбек', minivan: 'Минивэн', pickup: 'Пикап',
    convertible: 'Кабриолет', other: 'Другое',
  };
  const fuelLabels: Record<string, string> = {
    petrol: 'Бензин', diesel: 'Дизель', hybrid: 'Гибрид',
    phev: 'PHEV', electric: 'Электро', lpg: 'Газ', any: 'Любое',
  };
  const transmLabels: Record<string, string> = { manual: 'МКПП', auto: 'АКПП', any: 'Любая' };

  return (
    <View>
      <Section title="Авто" colors={colors} icon="car-sport">
        <View style={styles.row2}>
          <Input
            label="Марка" placeholder="BMW" value={car.make} colors={colors}
            onChangeText={(v) => setCar({ ...car, make: v })}
          />
          <Input
            label="Модель" placeholder="320d" value={car.model} colors={colors}
            onChangeText={(v) => setCar({ ...car, model: v })}
          />
        </View>
        {errors.car && <Text style={styles.errorText}>{errors.car}</Text>}

        <View style={styles.row2}>
          <Input
            label="Год от" placeholder="2018" value={car.yearFrom?.toString() || ''}
            colors={colors} keyboardType="numeric"
            onChangeText={(v) => setCar({ ...car, yearFrom: v ? parseInt(v, 10) : undefined })}
          />
          <Input
            label="Год до" placeholder="2024" value={car.yearTo?.toString() || ''}
            colors={colors} keyboardType="numeric"
            onChangeText={(v) => setCar({ ...car, yearTo: v ? parseInt(v, 10) : undefined })}
          />
        </View>

        <Label colors={colors}>Тип кузова</Label>
        <ChipRow
          colors={colors}
          options={bodyTypes.map((k: string) => ({ key: k, label: bodyLabels[k] || k }))}
          value={car.bodyType}
          onChange={(v) => setCar({ ...car, bodyType: v })}
        />

        <Label colors={colors}>Топливо</Label>
        <ChipRow
          colors={colors}
          options={fuelTypes.map((k: string) => ({ key: k, label: fuelLabels[k] || k }))}
          value={car.fuel}
          onChange={(v) => setCar({ ...car, fuel: v })}
        />

        <Label colors={colors}>Коробка</Label>
        <ChipRow
          colors={colors}
          options={transmissions.map((k: string) => ({ key: k, label: transmLabels[k] || k }))}
          value={car.transmission}
          onChange={(v) => setCar({ ...car, transmission: v })}
        />

        <Input
          label="Макс. пробег (км)" placeholder="150000"
          value={car.maxMileageKm?.toString() || ''} colors={colors} keyboardType="numeric"
          onChangeText={(v) => setCar({ ...car, maxMileageKm: v ? parseInt(v, 10) : undefined })}
        />
      </Section>

      <Section title="Бюджет (€, все включено)" colors={colors} icon="cash">
        <View style={styles.row2}>
          <Input
            label="От" placeholder="12000" value={budgetMin}
            colors={colors} keyboardType="numeric" onChangeText={setBudgetMin}
          />
          <Input
            label="До" placeholder="22000" value={budgetMax}
            colors={colors} keyboardType="numeric" onChangeText={setBudgetMax} required
          />
        </View>
        {errors.budget && <Text style={styles.errorText}>{errors.budget}</Text>}
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          Авто + растаможка + транспорт + сервис — всё под ключ.
        </Text>
      </Section>
    </View>
  );
}


// ════════════════════════════════════════════════════════════════════════════
// Step 2 — Route (from EU multi → to country single + city)
// ════════════════════════════════════════════════════════════════════════════
function Step2Route({
  colors, sourceCountries, destCountries,
  fromCountries, setFromCountries, toCountry, setToCountry,
  toCity, setToCity, toAddress, setToAddress, errors,
}: any) {
  const toggleFrom = (cc: string) => {
    setFromCountries(
      fromCountries.includes(cc)
        ? fromCountries.filter((c: string) => c !== cc)
        : [...fromCountries, cc]
    );
  };

  return (
    <View>
      <Section title="Откуда (страны ЕС)" colors={colors} icon="globe-outline">
        <Text style={[styles.hint, { color: colors.textSecondary, marginBottom: 8 }]}>
          Выберите одну или несколько стран — менеджер будет искать в этих рынках.
        </Text>
        <View style={styles.chipsWrap}>
          {sourceCountries.map((cc: string) => {
            const active = fromCountries.includes(cc);
            return (
              <TouchableOpacity
                key={cc}
                testID={`ai-from-${cc}`}
                style={[
                  styles.chipFlag,
                  {
                    backgroundColor: active ? colors.primary : colors.card,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => toggleFrom(cc)}
                activeOpacity={0.85}
              >
                <Text style={styles.chipFlagIcon}>{COUNTRY_FLAG[cc] || '🏳️'}</Text>
                <Text
                  style={[
                    styles.chipFlagLabel,
                    { color: active ? '#000' : colors.text },
                  ]}
                >
                  {COUNTRY_NAME_RU[cc] || cc}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {errors.from && <Text style={styles.errorText}>{errors.from}</Text>}
      </Section>

      <Section title="Куда доставить" colors={colors} icon="location">
        <Label colors={colors}>Страна назначения</Label>
        <View style={styles.chipsWrap}>
          {destCountries.map((cc: string) => {
            const active = toCountry === cc;
            return (
              <TouchableOpacity
                key={cc}
                testID={`ai-to-${cc}`}
                style={[
                  styles.chipFlag,
                  {
                    backgroundColor: active ? colors.primary : colors.card,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => setToCountry(cc)}
                activeOpacity={0.85}
              >
                <Text style={styles.chipFlagIcon}>{COUNTRY_FLAG[cc] || '🏳️'}</Text>
                <Text
                  style={[
                    styles.chipFlagLabel,
                    { color: active ? '#000' : colors.text },
                  ]}
                >
                  {COUNTRY_NAME_RU[cc] || cc}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {errors.to && <Text style={styles.errorText}>{errors.to}</Text>}

        <Input
          label="Город" placeholder="Киев / Минск / Ереван…"
          value={toCity} colors={colors} onChangeText={setToCity} required
        />
        {errors.toCity && <Text style={styles.errorText}>{errors.toCity}</Text>}

        <Input
          label="Адрес (необяз.)" placeholder="Улица, дом"
          value={toAddress} colors={colors} onChangeText={setToAddress}
        />
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          Доставка до двери. Если адрес неизвестен — оставьте пустым.
        </Text>
      </Section>
    </View>
  );
}


// ════════════════════════════════════════════════════════════════════════════
// Step 3 — Contact + timeline + reference links + notes
// ════════════════════════════════════════════════════════════════════════════
function Step3Contact({
  colors, timeline, setTimeline, phone, setPhone, telegram, setTelegram,
  channel, setChannel, referenceLinks, setReferenceLinks, notes, setNotes, errors,
}: any) {
  const timelineLabels: Record<string, string> = {
    asap: 'Срочно (1–2 недели)',
    '1_month': 'Месяц',
    '2_3_months': '2–3 месяца',
    flexible: 'Не спешу',
  };
  const channelLabels: Record<string, string> = {
    chat: 'Чат в приложении', phone: 'Звонок', telegram: 'Telegram',
  };

  return (
    <View>
      <Section title="Срочность" colors={colors} icon="time">
        <ChipRow
          colors={colors}
          options={['asap', '1_month', '2_3_months', 'flexible'].map((k) => ({
            key: k, label: timelineLabels[k],
          }))}
          value={timeline}
          onChange={setTimeline}
        />
      </Section>

      <Section title="Связь с вами" colors={colors} icon="call">
        <Input
          label="Телефон" placeholder="+380 50 123 45 67"
          value={phone} colors={colors} keyboardType="phone-pad"
          onChangeText={setPhone} required
        />
        {errors.phone && <Text style={styles.errorText}>{errors.phone}</Text>}

        <Input
          label="Telegram (необяз.)" placeholder="@username"
          value={telegram} colors={colors} onChangeText={setTelegram}
        />

        <Label colors={colors}>Предпочитаемый канал</Label>
        <ChipRow
          colors={colors}
          options={['chat', 'phone', 'telegram'].map((k) => ({
            key: k, label: channelLabels[k],
          }))}
          value={channel}
          onChange={setChannel}
        />
      </Section>

      <Section title="Ссылки на авто (необяз.)" colors={colors} icon="link">
        <TextInput
          testID="ai-links"
          value={referenceLinks}
          onChangeText={setReferenceLinks}
          placeholder={'https://www.mobile.de/...\nhttps://www.autoscout24.de/...'}
          placeholderTextColor={colors.textSecondary}
          multiline
          numberOfLines={3}
          style={[
            styles.input, styles.multiline,
            { backgroundColor: colors.card, color: colors.text, borderColor: colors.border },
          ]}
        />
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          Если присмотрели конкретные машины — вставьте ссылки (mobile.de, autoscout24,
          kleinanzeigen). До 8 шт., каждая с новой строки. Не обязательно — мы подберём сами.
        </Text>
      </Section>

      <Section title="Дополнительно (необяз.)" colors={colors} icon="document-text">
        <TextInput
          testID="ai-notes"
          value={notes}
          onChangeText={setNotes}
          placeholder="Например: один владелец, сервисная история, без аварий…"
          placeholderTextColor={colors.textSecondary}
          multiline
          numberOfLines={4}
          maxLength={2000}
          style={[
            styles.input, styles.multiline,
            { backgroundColor: colors.card, color: colors.text, borderColor: colors.border, minHeight: 100 },
          ]}
        />
      </Section>
    </View>
  );
}


// ════════════════════════════════════════════════════════════════════════════
// Reusable building blocks
// ════════════════════════════════════════════════════════════════════════════
function Section({ title, icon, colors, children }: any) {
  return (
    <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.sectionHead}>
        <Ionicons name={icon} size={18} color={colors.primary} />
        <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function Label({ children, colors }: any) {
  return <Text style={[styles.label, { color: colors.textSecondary }]}>{children}</Text>;
}

function Input({
  label, value, onChangeText, placeholder, colors, keyboardType, required,
}: any) {
  return (
    <View style={{ flex: 1, marginTop: 10 }}>
      <Label colors={colors}>{label}{required && <Text style={{ color: '#e54' }}> *</Text>}</Label>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textSecondary}
        keyboardType={keyboardType || 'default'}
        style={[
          styles.input,
          { backgroundColor: colors.background, color: colors.text, borderColor: colors.border },
        ]}
      />
    </View>
  );
}

function ChipRow({ options, value, onChange, colors }: any) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chipsRow}
    >
      {options.map((opt: any) => {
        const active = value === opt.key;
        return (
          <TouchableOpacity
            key={opt.key}
            style={[
              styles.chip,
              {
                backgroundColor: active ? colors.primary : colors.background,
                borderColor: active ? colors.primary : colors.border,
              },
            ]}
            onPress={() => onChange(opt.key)}
            activeOpacity={0.85}
          >
            <Text
              style={[
                styles.chipLabel,
                { color: active ? '#000' : colors.text, fontWeight: active ? '700' : '500' },
              ]}
            >
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}


// ════════════════════════════════════════════════════════════════════════════
// Styles
// ════════════════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1,
  },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  headerSub: { fontSize: 12, marginTop: 2 },
  progressRow: {
    flexDirection: 'row', justifyContent: 'center',
    gap: 6, paddingTop: 10, paddingBottom: 4,
  },
  progressDot: { width: 32, height: 4, borderRadius: 2 },

  section: {
    borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 14,
  },
  sectionHead: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700' },

  label: { fontSize: 12, fontWeight: '600', marginTop: 12, marginBottom: 6,
    textTransform: 'uppercase', letterSpacing: 0.4 },
  input: {
    borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 15, marginTop: 4,
  },
  multiline: { textAlignVertical: 'top', minHeight: 70 },
  row2: { flexDirection: 'row', gap: 10 },
  hint: { fontSize: 11, marginTop: 8, lineHeight: 15 },
  errorText: { color: '#e54', fontSize: 12, marginTop: 6 },

  chipsRow: { gap: 8, paddingVertical: 4, paddingRight: 6 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1,
  },
  chipLabel: { fontSize: 13 },

  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chipFlag: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1,
  },
  chipFlagIcon: { fontSize: 14 },
  chipFlagLabel: { fontSize: 13, fontWeight: '600' },

  footer: {
    flexDirection: 'row', gap: 10, padding: 14, borderTopWidth: 1,
  },
  btnPrimary: {
    flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
    gap: 8, paddingVertical: 14, borderRadius: 12,
  },
  btnPrimaryText: { color: '#000', fontSize: 15, fontWeight: '800' },
  btnSecondary: {
    flex: 1, justifyContent: 'center', alignItems: 'center',
    paddingVertical: 14, borderRadius: 12, borderWidth: 1,
  },
  btnSecondaryText: { fontSize: 15, fontWeight: '700' },
});
