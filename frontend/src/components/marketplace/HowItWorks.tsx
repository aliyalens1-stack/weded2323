/**
 * HowItWorks — 3-step explainer card.
 *
 * Shown when the public feed is empty (zero open requests). Educates the user
 * how the exchange works and converts curiosity into a "create" action.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useThemeContext } from '../../context/ThemeContext';

type StepProps = { icon: any; n: number; title: string; body: string };

export function HowItWorks() {
  const { t } = useTranslation();
  const { colors } = useThemeContext();

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.headerRow}>
        <Ionicons name="information-circle-outline" size={16} color={colors.primary} />
        <Text style={[styles.kicker, { color: colors.primary }]}>
          {t('service_marketplace.how_kicker', { defaultValue: 'КАК РАБОТАЕТ БИРЖА' })}
        </Text>
      </View>

      <Text style={[styles.title, { color: colors.text }]}>
        {t('service_marketplace.how_title', { defaultValue: 'Открытый рынок автоуслуг' })}
      </Text>
      <Text style={[styles.lead, { color: colors.textSecondary }]}>
        {t('service_marketplace.how_lead', {
          defaultValue: 'Клиент создаёт заявку — провайдеры со всей сети делают ставки. Выбираете лучшее предложение по цене, ETA и рейтингу.',
        })}
      </Text>

      <View style={styles.steps}>
        <Step
          n={1}
          icon="create-outline"
          title={t('service_marketplace.how_step1_title', { defaultValue: '1. Создайте заявку' })}
          body={t('service_marketplace.how_step1_body', {
            defaultValue: 'Опишите услугу, город, желаемый бюджет и срочность. Это бесплатно.',
          })}
        />
        <Step
          n={2}
          icon="megaphone-outline"
          title={t('service_marketplace.how_step2_title', { defaultValue: '2. Получите предложения' })}
          body={t('service_marketplace.how_step2_body', {
            defaultValue: 'Провайдеры отправляют ставки с ценой и временем выполнения. Чат с каждым в одном окне.',
          })}
        />
        <Step
          n={3}
          icon="checkmark-done-outline"
          title={t('service_marketplace.how_step3_title', { defaultValue: '3. Выберите и оплатите' })}
          body={t('service_marketplace.how_step3_body', {
            defaultValue: 'Принимаете лучшее предложение, оплата держится в эскроу до завершения работы.',
          })}
        />
      </View>
    </View>
  );
}

function Step({ icon, n: _n, title, body }: StepProps) {
  const { colors } = useThemeContext();
  return (
    <View style={styles.stepRow}>
      <View style={[styles.stepIcon, { backgroundColor: colors.primary + '1F', borderColor: colors.primary + '55' }]}>
        <Ionicons name={icon} size={16} color={colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.stepTitle, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.stepBody, { color: colors.textSecondary }]}>{body}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 16,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  title: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2, marginBottom: 6 },
  lead: { fontSize: 13, lineHeight: 19, marginBottom: 14 },
  steps: { gap: 12 },
  stepRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  stepIcon: {
    width: 32, height: 32, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
  },
  stepTitle: { fontSize: 13, fontWeight: '700', marginBottom: 2 },
  stepBody: { fontSize: 12, lineHeight: 17 },
});
