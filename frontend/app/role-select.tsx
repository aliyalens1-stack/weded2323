import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useThemeContext } from '../src/context/ThemeContext';
import { api } from '../src/services/api';
import { useAuth } from '../src/context/AuthContext';
import Brand from '../src/components/Brand';
import Text from '../src/components/ui/Text';

type RoleChoice = 'customer' | 'inspector';

export default function RoleSelectScreen() {
  const { colors, isDark } = useThemeContext();
  const router = useRouter();
  const auth = useAuth();
  const styles = makeStyles(colors, isDark);

  const [selected, setSelected] = useState<RoleChoice | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleContinue = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      // PATCH /api/auth/me with selected intent role.
      // The backend already created the user with a role, but we re-affirm
      // here in case user switched intent at the role-select stage.
      const targetRole = selected === 'inspector' ? 'inspector' : 'customer';
      try {
        await api.patch('/auth/me', { role: targetRole });
      } catch {
        // Non-blocking — the user is already authenticated; we still proceed.
      }
      // Refresh local AuthContext from /me so UI shows correct mode/tabs.
      try {
        const meResp = await api.get('/auth/me');
        // AuthContext exposes setUser via consumer; we update token-backed state
        // through the public refresh path if available, otherwise the next
        // protected page-load will hydrate from /auth/me anyway.
        if (typeof (auth as any).refresh === 'function') {
          await (auth as any).refresh();
        }
      } catch {
        /* ignore */
      }
      await AsyncStorage.setItem('selected_role', targetRole);
      if (targetRole === 'inspector') {
        router.replace('/inspector');
      } else {
        router.replace('/(tabs)');
      }
    } catch (err: any) {
      Alert.alert('Ошибка', err?.response?.data?.message || 'Не удалось сохранить роль');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} testID="role-select-screen">
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.brandRow}>
          <Brand height={26} testID="role-select-logo" />
        </View>

        <Text variant="h1" style={styles.title}>Кто вы?</Text>
        <Text variant="body" tone="muted" style={styles.subtitle}>
          Выберите, как вы хотите использовать платформу. Это можно изменить позже в настройках.
        </Text>

        {/* Customer */}
        <TouchableOpacity
          style={[styles.card, selected === 'customer' && styles.cardSelected]}
          onPress={() => setSelected('customer')}
          activeOpacity={0.9}
          testID="role-customer-card"
        >
          <View style={styles.cardIconBox}>
            <Ionicons name="car-sport" size={28} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="h3" weight="900" style={styles.cardTitle}>Клиент</Text>
            <Text variant="body" tone="muted" style={styles.cardHint}>
              Найти инспектора и заказать проверку авто перед покупкой
            </Text>
            <View style={styles.bulletList}>
              <Bullet text="60-точечная инспекция" colors={colors} />
              <Bullet text="Отчёт за 24 часа" colors={colors} />
              <Bullet text="Escrow-защита платежей" colors={colors} />
            </View>
          </View>
          <View style={[styles.radio, selected === 'customer' && styles.radioOn]}>
            {selected === 'customer' && <View style={styles.radioDot} />}
          </View>
        </TouchableOpacity>

        {/* Inspector */}
        <TouchableOpacity
          style={[styles.card, selected === 'inspector' && styles.cardSelected]}
          onPress={() => setSelected('inspector')}
          activeOpacity={0.9}
          testID="role-inspector-card"
        >
          <View style={styles.cardIconBox}>
            <Ionicons name="briefcase" size={28} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="h3" weight="900" style={styles.cardTitle}>Инспектор</Text>
            <Text variant="body" tone="muted" style={styles.cardHint}>
              Стать исполнителем — выполнять заявки клиентов и зарабатывать
            </Text>
            <View style={styles.bulletList}>
              <Bullet text="Заявки рядом с вами" colors={colors} />
              <Bullet text="Гибкий график" colors={colors} />
              <Bullet text="Прозрачные выплаты" colors={colors} />
            </View>
          </View>
          <View style={[styles.radio, selected === 'inspector' && styles.radioOn]}>
            {selected === 'inspector' && <View style={styles.radioDot} />}
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.continue, (!selected || submitting) && styles.continueDisabled]}
          onPress={handleContinue}
          disabled={!selected || submitting}
          testID="role-continue-btn"
          activeOpacity={0.85}
        >
          {submitting ? (
            <ActivityIndicator color="#0F1115" />
          ) : (
            <>
              <Text weight="900" style={styles.continueText}>Продолжить</Text>
              <Ionicons name="arrow-forward" size={18} color="#0F1115" />
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

function Bullet({ text, colors }: { text: string; colors: any }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
      <Ionicons name="checkmark-circle" size={14} color={colors.brand} />
      <Text variant="caption" tone="muted">{text}</Text>
    </View>
  );
}

const makeStyles = (colors: any, isDark: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    scroll: { padding: 20, paddingBottom: 32 },
    brandRow: { alignItems: 'center', marginTop: 8, marginBottom: 22 },
    title: { fontSize: 30, fontWeight: '900', color: colors.text, textAlign: 'center' },
    subtitle: { textAlign: 'center', marginTop: 8, marginBottom: 24, paddingHorizontal: 8 },
    card: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 14,
      backgroundColor: isDark ? '#191C22' : '#F4F5F7',
      borderRadius: 16,
      borderWidth: 1.5,
      borderColor: isDark ? '#22262E' : '#E5E7EB',
      padding: 18,
      marginBottom: 14,
    },
    cardSelected: {
      borderColor: colors.brand,
      backgroundColor: 'rgba(245, 184, 0, 0.06)',
      shadowColor: colors.brand,
      shadowOpacity: 0.2,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 0 },
      elevation: 3,
    },
    cardIconBox: {
      width: 52,
      height: 52,
      borderRadius: 14,
      backgroundColor: 'rgba(245, 184, 0, 0.12)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardTitle: { color: colors.text, marginBottom: 4 },
    cardHint: { lineHeight: 19 },
    bulletList: { marginTop: 8 },
    radio: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: colors.textMuted,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 4,
    },
    radioOn: { borderColor: colors.brand },
    radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.brand },
    continue: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.brand,
      paddingVertical: 16,
      borderRadius: 14,
      marginTop: 6,
    },
    continueDisabled: { opacity: 0.5 },
    continueText: { fontSize: 16, color: '#0F1115' },
  });
