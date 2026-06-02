/**
 * Auto-Import — Request details with full lifecycle tracker.
 *
 * Shows:
 *   • Stage tracker (9 steps, current highlighted)
 *   • Order summary (car / route / budget / contact)
 *   • Candidates list with select-action when stage=candidates_ready
 *   • Quote breakdown with accept-action when quote is issued
 *   • Timeline of all events
 *   • Cancel button (active until delivered/cancelled)
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator,
  Alert, RefreshControl, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { useThemeContext } from '../../src/context/ThemeContext';
import {
  AutoImport, STAGE_ORDER, STAGE_INFO, COUNTRY_FLAG, COUNTRY_NAME_RU,
  type ImportRequest, type Candidate, type Quote, type ImportStage,
} from '../../src/services/autoImport';

export default function AutoImportDetailScreen() {
  const { colors } = useThemeContext();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<ImportRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [acting, setActing] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await AutoImport.get(String(id));
      setData(d);
    } catch (e: any) {
      Alert.alert('Ошибка', e?.response?.data?.detail || e?.message || 'Не удалось загрузить заявку');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const onSelectCandidate = async (cid: string) => {
    setActing(true);
    try {
      const d = await AutoImport.selectCandidate(String(id), cid);
      setData(d);
    } catch (e: any) {
      Alert.alert('Ошибка', e?.response?.data?.detail || e?.message || '');
    } finally { setActing(false); }
  };

  const onAcceptQuote = async () => {
    Alert.alert(
      'Подтверждение',
      'Принимая расчёт, вы соглашаетесь на оплату через escrow. Деньги будут разморожены менеджеру только после доставки авто.',
      [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Принять', style: 'default', onPress: async () => {
          setActing(true);
          try {
            const d = await AutoImport.acceptQuote(String(id));
            setData(d);
          } catch (e: any) {
            Alert.alert('Ошибка', e?.response?.data?.detail || e?.message || '');
          } finally { setActing(false); }
        }},
      ]
    );
  };

  const onCancel = () => {
    Alert.alert('Отменить заявку?', 'После отмены заявку нельзя будет восстановить.', [
      { text: 'Не отменять', style: 'cancel' },
      { text: 'Отменить', style: 'destructive', onPress: async () => {
        setActing(true);
        try {
          const d = await AutoImport.cancel(String(id));
          setData(d);
        } catch (e: any) {
          Alert.alert('Ошибка', e?.response?.data?.detail || e?.message || '');
        } finally { setActing(false); }
      }},
    ]);
  };

  if (loading || !data) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
        <ActivityIndicator style={{ marginTop: 100 }} color={colors.primary} />
      </SafeAreaView>
    );
  }

  const events = data.timeline || data.timeline_events || [];
  const isCancelled = data.stage === 'cancelled';
  const isDelivered = data.stage === 'delivered';
  const canCancel = !isCancelled && !isDelivered;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} testID="ai-detail-back">
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[styles.title, { color: colors.text }]}>Пригон авто</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            #{data.id.slice(0, 8)} · создана {new Date(data.createdAt).toLocaleDateString('ru-RU')}
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={colors.primary}
          />
        }
      >
        <StageTracker stage={data.stage as ImportStage} colors={colors} />

        <OrderSummary data={data} colors={colors} />

        {data.candidates && data.candidates.length > 0 && (
          <CandidatesBlock
            candidates={data.candidates}
            selectedId={data.selectedCandidateId}
            stage={data.stage as ImportStage}
            colors={colors}
            disabled={acting}
            onSelect={onSelectCandidate}
          />
        )}

        {data.quote && (
          <QuoteBlock
            quote={data.quote}
            colors={colors}
            disabled={acting}
            onAccept={onAcceptQuote}
          />
        )}

        <TimelineBlock events={events} colors={colors} />

        {canCancel && (
          <TouchableOpacity
            testID="ai-cancel"
            style={[styles.cancelBtn, { borderColor: '#e54' }]}
            onPress={onCancel}
            disabled={acting}
          >
            <Ionicons name="close-circle" size={18} color="#e54" />
            <Text style={styles.cancelBtnText}>Отменить заявку</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}


// ════════════════════════════════════════════════════════════════════════════
// Stage tracker — vertical 9-step rail with current highlighted
// ════════════════════════════════════════════════════════════════════════════
function StageTracker({ stage, colors }: { stage: ImportStage; colors: any }) {
  if (stage === 'cancelled') {
    return (
      <View style={[styles.cancelBanner, { backgroundColor: '#e5444415', borderColor: '#e54' }]}>
        <Ionicons name="close-circle" size={22} color="#e54" />
        <Text style={[styles.cancelBannerText, { color: '#e54' }]}>Заявка отменена</Text>
      </View>
    );
  }
  const currentIdx = STAGE_ORDER.indexOf(stage);
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.cardTitle, { color: colors.text }]}>Этапы</Text>
      {STAGE_ORDER.map((s, idx) => {
        const passed = idx < currentIdx;
        const active = idx === currentIdx;
        const info = STAGE_INFO[s];
        return (
          <View key={s} style={styles.stageRow}>
            <View style={styles.stageRail}>
              <View
                style={[
                  styles.stageDot,
                  {
                    backgroundColor: passed || active ? colors.primary : colors.border,
                    borderColor: active ? colors.primary : 'transparent',
                    borderWidth: active ? 4 : 0,
                  },
                ]}
              >
                {passed && <Ionicons name="checkmark" size={11} color="#000" />}
              </View>
              {idx < STAGE_ORDER.length - 1 && (
                <View
                  style={[
                    styles.stageLine,
                    { backgroundColor: passed ? colors.primary : colors.border },
                  ]}
                />
              )}
            </View>
            <View style={{ flex: 1, paddingBottom: idx === STAGE_ORDER.length - 1 ? 0 : 12 }}>
              <Text
                style={[
                  styles.stageTitle,
                  {
                    color: active ? colors.text : passed ? colors.text : colors.textSecondary,
                    fontWeight: active ? '800' : passed ? '600' : '500',
                  },
                ]}
              >
                {info.ru}
              </Text>
              {(active || passed) && (
                <Text style={[styles.stageSub, { color: colors.textSecondary }]}>{info.sub}</Text>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}


// ════════════════════════════════════════════════════════════════════════════
// Order summary — what the customer asked for
// ════════════════════════════════════════════════════════════════════════════
function OrderSummary({ data, colors }: { data: ImportRequest; colors: any }) {
  const { car, route, budget, timeline } = data;
  const carLine = [car.make, car.model].filter(Boolean).join(' ');
  const yearLine = car.yearFrom || car.yearTo
    ? `${car.yearFrom || '…'}–${car.yearTo || '…'}` : '';
  const fromFlags = (route.fromCountries || [])
    .map((c) => `${COUNTRY_FLAG[c] || ''} ${COUNTRY_NAME_RU[c] || c}`).join(', ') || '—';
  const toLine = `${COUNTRY_FLAG[route.toCountry] || ''} ${COUNTRY_NAME_RU[route.toCountry] || route.toCountry}, ${route.toCity}`;
  const timelineRu: Record<string, string> = {
    asap: 'срочно', '1_month': 'месяц', '2_3_months': '2–3 месяца', flexible: 'не спешу',
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.cardTitle, { color: colors.text }]}>Что везём</Text>
      <Row colors={colors} k="Авто" v={carLine || '— подберём сами'} />
      {yearLine && <Row colors={colors} k="Годы" v={yearLine} />}
      {car.bodyType && <Row colors={colors} k="Кузов" v={car.bodyType} />}
      {car.fuel && car.fuel !== 'any' && <Row colors={colors} k="Топливо" v={car.fuel} />}
      {car.transmission && car.transmission !== 'any' && <Row colors={colors} k="КПП" v={car.transmission} />}
      {car.maxMileageKm && <Row colors={colors} k="Макс. пробег" v={`${car.maxMileageKm.toLocaleString('ru-RU')} км`} />}
      <Row colors={colors} k="Бюджет" v={`€${budget.min ? budget.min.toLocaleString('ru-RU') + '–' : 'до '}${budget.max.toLocaleString('ru-RU')}${budget.includeFees ? ' (под ключ)' : ''}`} />
      <Row colors={colors} k="Откуда" v={fromFlags} />
      <Row colors={colors} k="Куда" v={toLine} />
      {route.toAddress && <Row colors={colors} k="Адрес" v={route.toAddress} />}
      <Row colors={colors} k="Срок" v={timelineRu[timeline] || timeline} />
      {data.notes && (
        <View style={{ marginTop: 10 }}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>Комментарий</Text>
          <Text style={[styles.notesText, { color: colors.text }]}>{data.notes}</Text>
        </View>
      )}
      {data.referenceLinks?.length > 0 && (
        <View style={{ marginTop: 10 }}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>Ссылки</Text>
          {data.referenceLinks.map((url, i) => (
            <TouchableOpacity key={i} onPress={() => Linking.openURL(url).catch(() => {})}>
              <Text style={[styles.linkText, { color: colors.primary }]} numberOfLines={1}>
                {url}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}


function Row({ k, v, colors }: { k: string; v: string; colors: any }) {
  return (
    <View style={styles.rowKV}>
      <Text style={[styles.kvKey, { color: colors.textSecondary }]}>{k}</Text>
      <Text style={[styles.kvVal, { color: colors.text }]}>{v}</Text>
    </View>
  );
}


// ════════════════════════════════════════════════════════════════════════════
// Candidates list
// ════════════════════════════════════════════════════════════════════════════
function CandidatesBlock({
  candidates, selectedId, stage, colors, disabled, onSelect,
}: any) {
  const canSelect = stage === 'candidates_ready';
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.cardTitle, { color: colors.text }]}>
        Варианты от менеджера · {candidates.length}
      </Text>
      {candidates.map((c: Candidate) => {
        const sel = c.id === selectedId;
        return (
          <View
            key={c.id}
            style={[
              styles.candidateCard,
              {
                backgroundColor: colors.background,
                borderColor: sel ? colors.primary : colors.border,
                borderWidth: sel ? 2 : 1,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text style={[styles.candTitle, { color: colors.text }]} numberOfLines={2}>
                {c.title}
              </Text>
              <Text style={[styles.candPrice, { color: colors.primary }]}>
                €{c.price.toLocaleString('ru-RU')}
              </Text>
            </View>
            <View style={styles.candMetaRow}>
              {c.year && <MetaChip text={String(c.year)} colors={colors} />}
              {c.mileageKm && <MetaChip text={`${c.mileageKm.toLocaleString('ru-RU')} км`} colors={colors} />}
              {c.sourceCountry && (
                <MetaChip
                  text={`${COUNTRY_FLAG[c.sourceCountry] || ''} ${c.sellerCity || c.sourceCountry}`}
                  colors={colors}
                />
              )}
            </View>
            {(c.pros?.length || c.cons?.length) ? (
              <View style={{ marginTop: 8 }}>
                {c.pros?.map((p, i) => (
                  <Text key={`p${i}`} style={[styles.pros, { color: '#4caf50' }]}>+ {p}</Text>
                ))}
                {c.cons?.map((co, i) => (
                  <Text key={`c${i}`} style={[styles.pros, { color: '#e54' }]}>− {co}</Text>
                ))}
              </View>
            ) : null}
            {c.sourceUrl && (
              <TouchableOpacity onPress={() => Linking.openURL(c.sourceUrl!).catch(() => {})}>
                <Text style={[styles.linkText, { color: colors.primary, marginTop: 6 }]}
                  numberOfLines={1}>
                  Источник: {c.sourceUrl}
                </Text>
              </TouchableOpacity>
            )}
            {canSelect && (
              <TouchableOpacity
                testID={`ai-select-${c.id}`}
                disabled={disabled || sel}
                onPress={() => onSelect(c.id)}
                style={[
                  styles.selectBtn,
                  {
                    backgroundColor: sel ? colors.primary : 'transparent',
                    borderColor: colors.primary,
                  },
                ]}
              >
                <Ionicons
                  name={sel ? 'checkmark-circle' : 'ellipse-outline'}
                  size={18}
                  color={sel ? '#000' : colors.primary}
                />
                <Text
                  style={[
                    styles.selectBtnText,
                    { color: sel ? '#000' : colors.primary },
                  ]}
                >
                  {sel ? 'Выбрано' : 'Выбрать этот'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}
      {!canSelect && stage !== 'sourcing' && (
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          Вы уже выбрали вариант. Менеджер готовит финальный расчёт.
        </Text>
      )}
    </View>
  );
}


function MetaChip({ text, colors }: { text: string; colors: any }) {
  return (
    <View style={[styles.metaChip, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.metaChipText, { color: colors.textSecondary }]}>{text}</Text>
    </View>
  );
}


// ════════════════════════════════════════════════════════════════════════════
// Final quote breakdown
// ════════════════════════════════════════════════════════════════════════════
function QuoteBlock({ quote, colors, disabled, onAccept }: any) {
  const total = quote.carPrice + quote.customs + quote.excise +
    quote.vat + quote.transport + quote.serviceFee;
  const accepted = !!quote.acceptedAt;
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.cardTitle, { color: colors.text }]}>Итоговый расчёт</Text>
      <Row colors={colors} k="Авто" v={`€${quote.carPrice.toLocaleString('ru-RU')}`} />
      {quote.customs > 0 && <Row colors={colors} k="Растаможка" v={`€${quote.customs.toLocaleString('ru-RU')}`} />}
      {quote.excise > 0 && <Row colors={colors} k="Акциз" v={`€${quote.excise.toLocaleString('ru-RU')}`} />}
      {quote.vat > 0 && <Row colors={colors} k="НДС" v={`€${quote.vat.toLocaleString('ru-RU')}`} />}
      {quote.transport > 0 && <Row colors={colors} k="Транспорт" v={`€${quote.transport.toLocaleString('ru-RU')}`} />}
      {quote.serviceFee > 0 && <Row colors={colors} k="Сервис платформы" v={`€${quote.serviceFee.toLocaleString('ru-RU')}`} />}
      <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
        <Text style={[styles.totalLabel, { color: colors.text }]}>Итого под ключ</Text>
        <Text style={[styles.totalValue, { color: colors.primary }]}>
          €{total.toLocaleString('ru-RU')}
        </Text>
      </View>
      {quote.etaDays && (
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          Срок поставки ≈ {quote.etaDays} дней с момента оплаты.
        </Text>
      )}
      {accepted ? (
        <View style={[styles.acceptedBadge, { backgroundColor: '#4caf5020' }]}>
          <Ionicons name="checkmark-circle" size={18} color="#4caf50" />
          <Text style={[styles.acceptedText, { color: '#4caf50' }]}>
            Принято {new Date(quote.acceptedAt).toLocaleDateString('ru-RU')}
          </Text>
        </View>
      ) : (
        <TouchableOpacity
          testID="ai-accept-quote"
          style={[styles.btnPrimary, { backgroundColor: colors.primary }]}
          disabled={disabled}
          onPress={onAccept}
        >
          <Ionicons name="shield-checkmark" size={18} color="#000" />
          <Text style={styles.btnPrimaryText}>Принять расчёт</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}


// ════════════════════════════════════════════════════════════════════════════
// Timeline
// ════════════════════════════════════════════════════════════════════════════
function TimelineBlock({ events, colors }: any) {
  if (!events?.length) return null;
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.cardTitle, { color: colors.text }]}>История</Text>
      {events.map((e: any) => (
        <View key={e.id} style={styles.eventRow}>
          <View style={[styles.eventDot, { backgroundColor: colors.primary }]} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.eventTitle, { color: colors.text }]}>
              {prettyEventTitle(e)}
            </Text>
            {e.message && <Text style={[styles.eventMsg, { color: colors.textSecondary }]}>{e.message}</Text>}
            <Text style={[styles.eventTime, { color: colors.textSecondary }]}>
              {new Date(e.createdAt).toLocaleString('ru-RU')}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}


function prettyEventTitle(e: any): string {
  switch (e.type) {
    case 'created': return 'Заявка создана';
    case 'stage_change': return `Этап: ${STAGE_INFO[e.toStage as ImportStage]?.ru || e.toStage}`;
    case 'assigned': return 'Назначен менеджер';
    case 'candidate_added': return 'Добавлен вариант авто';
    case 'candidate_selected': return 'Вы выбрали вариант';
    case 'quote_issued': return 'Выставлен итоговый расчёт';
    case 'quote_accepted': return 'Вы приняли расчёт';
    case 'cancelled': return 'Заявка отменена';
    case 'note': return e.actorRole === 'admin' ? 'Комментарий менеджера' : 'Ваш комментарий';
    default: return e.type;
  }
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
  title: { fontSize: 18, fontWeight: '800' },
  subtitle: { fontSize: 12, marginTop: 2 },

  card: {
    borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 14,
  },
  cardTitle: { fontSize: 15, fontWeight: '700', marginBottom: 10 },

  // Stage tracker
  stageRow: { flexDirection: 'row', alignItems: 'flex-start' },
  stageRail: { width: 24, alignItems: 'center' },
  stageDot: {
    width: 18, height: 18, borderRadius: 9,
    alignItems: 'center', justifyContent: 'center', marginTop: 2,
  },
  stageLine: { width: 2, flex: 1, marginTop: 2 },
  stageTitle: { fontSize: 14 },
  stageSub: { fontSize: 12, marginTop: 2 },

  cancelBanner: {
    flexDirection: 'row', gap: 10, alignItems: 'center',
    borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 14,
  },
  cancelBannerText: { fontSize: 14, fontWeight: '700' },

  rowKV: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    gap: 12, paddingVertical: 6,
  },
  kvKey: { fontSize: 13, fontWeight: '500' },
  kvVal: { fontSize: 13, fontWeight: '600', textAlign: 'right', flexShrink: 1 },

  label: {
    fontSize: 11, fontWeight: '600', textTransform: 'uppercase',
    letterSpacing: 0.4, marginBottom: 6,
  },
  notesText: { fontSize: 13, lineHeight: 18 },
  linkText: { fontSize: 13, textDecorationLine: 'underline', marginTop: 4 },

  // Candidates
  candidateCard: {
    borderRadius: 12, padding: 12, marginBottom: 10,
  },
  candTitle: { fontSize: 15, fontWeight: '700', flex: 1 },
  candPrice: { fontSize: 16, fontWeight: '800' },
  candMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  metaChip: {
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1,
  },
  metaChipText: { fontSize: 11, fontWeight: '600' },
  pros: { fontSize: 12, lineHeight: 17, fontWeight: '500' },
  selectBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 6, marginTop: 10, paddingVertical: 10, borderRadius: 10, borderWidth: 1,
  },
  selectBtnText: { fontSize: 13, fontWeight: '700' },

  // Quote
  totalRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingTop: 10, marginTop: 8, borderTopWidth: 1,
  },
  totalLabel: { fontSize: 14, fontWeight: '700' },
  totalValue: { fontSize: 18, fontWeight: '800' },
  hint: { fontSize: 12, marginTop: 8, lineHeight: 16 },
  acceptedBadge: {
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
    paddingVertical: 12, borderRadius: 10, marginTop: 12,
  },
  acceptedText: { fontSize: 14, fontWeight: '700' },

  btnPrimary: {
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8,
    paddingVertical: 14, borderRadius: 12, marginTop: 12,
  },
  btnPrimaryText: { color: '#000', fontSize: 15, fontWeight: '800' },

  // Timeline
  eventRow: { flexDirection: 'row', gap: 12, paddingVertical: 8 },
  eventDot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
  eventTitle: { fontSize: 13, fontWeight: '600' },
  eventMsg: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  eventTime: { fontSize: 11, marginTop: 4 },

  cancelBtn: {
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
    paddingVertical: 14, borderRadius: 12, borderWidth: 1, marginTop: 8,
  },
  cancelBtnText: { color: '#e54', fontSize: 14, fontWeight: '700' },
});
