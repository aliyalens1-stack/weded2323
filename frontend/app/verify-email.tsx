import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useThemeContext } from '../src/context/ThemeContext';
import { authAPI } from '../src/services/api';
import Brand from '../src/components/Brand';
import Text from '../src/components/ui/Text';

const PENDING_REG_KEY = 'pending_registration';
const RESEND_SECONDS = 60;

export default function VerifyEmailScreen() {
  const { colors, isDark } = useThemeContext();
  const router = useRouter();
  const params = useLocalSearchParams<{
    verificationId?: string;
    email?: string;
    role?: string;
    devCode?: string;
  }>();

  const [verificationId, setVerificationId] = useState(params.verificationId || '');
  const [email, setEmail] = useState(params.email || '');
  const [role, setRole] = useState<string>((params.role as string) || 'customer');
  const [devCode, setDevCode] = useState<string | undefined>(params.devCode || undefined);

  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [timer, setTimer] = useState(RESEND_SECONDS);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(null);

  const inputRefs = useRef<(TextInput | null)[]>([]);
  const styles = makeStyles(colors, isDark);

  // Rehydrate from AsyncStorage if user reloaded.
  useEffect(() => {
    if (!verificationId) {
      (async () => {
        const stored = await AsyncStorage.getItem(PENDING_REG_KEY);
        if (stored) {
          try {
            const parsed = JSON.parse(stored);
            setVerificationId(parsed.verificationId);
            setEmail(parsed.email);
            setRole(parsed.role || 'customer');
            setDevCode(parsed.devCode);
          } catch {
            // ignore
          }
        }
      })();
    }
  }, []);

  // Resend countdown.
  useEffect(() => {
    if (timer <= 0) return;
    const id = setInterval(() => setTimer((t) => (t > 0 ? t - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [timer]);

  const handleDigitChange = useCallback(
    (idx: number, value: string) => {
      // Allow paste of full 6-digit code.
      if (value.length > 1) {
        const cleaned = value.replace(/\D/g, '').slice(0, 6).split('');
        const next = ['', '', '', '', '', ''].map((_, i) => cleaned[i] || '');
        setDigits(next);
        const lastFilled = next.findIndex((d) => d === '');
        const focusIdx = lastFilled === -1 ? 5 : Math.max(0, lastFilled - 1);
        inputRefs.current[focusIdx]?.focus();
        return;
      }
      const digit = value.replace(/\D/g, '').slice(0, 1);
      const next = [...digits];
      next[idx] = digit;
      setDigits(next);
      setError(null);
      if (digit && idx < 5) inputRefs.current[idx + 1]?.focus();
    },
    [digits]
  );

  const handleKeyPress = (idx: number, key: string) => {
    if (key === 'Backspace' && !digits[idx] && idx > 0) {
      inputRefs.current[idx - 1]?.focus();
    }
  };

  // Auto-verify when all 6 are filled.
  useEffect(() => {
    const code = digits.join('');
    if (code.length === 6 && !verifying && verificationId) {
      void verify(code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digits.join('')]);

  const verify = async (codeOverride?: string) => {
    const code = codeOverride ?? digits.join('');
    if (code.length !== 6) {
      setError('Введите все 6 цифр');
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      const resp = await authAPI.v2RegisterVerify(verificationId, code, role);
      const { accessToken } = resp.data;
      await AsyncStorage.setItem('auth_token', accessToken);
      await AsyncStorage.removeItem(PENDING_REG_KEY);
      // Always go to role selection so user picks customer/inspector
      // (we already wrote role from registration, but this is the
      // "what kind of journey" moment).
      router.replace('/role-select');
    } catch (err: any) {
      const status = err?.response?.status;
      const data = err?.response?.data;
      const code = data?.details?.code || data?.code;
      let msg = data?.message || 'Не удалось подтвердить код';
      if (status === 400 && code === 'INVALID_CODE') {
        const remaining = data?.details?.remainingAttempts;
        if (typeof remaining === 'number') setRemainingAttempts(remaining);
        msg = `Неверный код${typeof remaining === 'number' ? `. Осталось попыток: ${remaining}` : ''}`;
      } else if (status === 410) {
        msg = 'Код истёк. Запросите новый.';
      } else if (status === 429) {
        msg = 'Слишком много попыток. Запросите новый код.';
      } else if (status === 404) {
        msg = 'Сессия регистрации не найдена. Начните заново.';
      } else if (status === 409) {
        msg = 'Этот email уже зарегистрирован. Войдите.';
      }
      setError(msg);
      // Clear digits on wrong code so user can re-type.
      setDigits(['', '', '', '', '', '']);
      setTimeout(() => inputRefs.current[0]?.focus(), 50);
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (timer > 0 || resending || !verificationId) return;
    setResending(true);
    setError(null);
    try {
      const resp = await authAPI.v2RegisterResend(verificationId);
      setTimer(RESEND_SECONDS);
      setDigits(['', '', '', '', '', '']);
      setRemainingAttempts(null);
      if (resp.data?.devCode) setDevCode(resp.data.devCode);
      Alert.alert('Готово', 'Новый код отправлен на ваш email.');
    } catch (err: any) {
      const status = err?.response?.status;
      const data = err?.response?.data;
      let msg = data?.message || 'Не удалось отправить код повторно';
      if (status === 429) {
        const retry = data?.details?.retryInSeconds;
        msg = `Подождите${retry ? ` ${retry} сек` : ''} перед повторной отправкой.`;
        if (retry) setTimer(retry);
      }
      Alert.alert('Ошибка', msg);
    } finally {
      setResending(false);
    }
  };

  const handleChangeEmail = () => {
    Alert.alert(
      'Изменить email?',
      'Вы вернётесь на форму регистрации. Текущий код станет недействительным.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Изменить',
          style: 'destructive',
          onPress: async () => {
            await AsyncStorage.removeItem(PENDING_REG_KEY);
            router.replace('/register');
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container} testID="verify-email-screen">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.headerRow}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => router.back()}
              testID="verify-back-btn"
            >
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </TouchableOpacity>
            <Brand height={24} testID="verify-logo" />
            <View style={{ width: 44 }} />
          </View>

          <View style={styles.iconCircle}>
            <Ionicons name="mail-open" size={36} color={colors.brand} />
          </View>

          <Text variant="h1" style={styles.title}>Подтверждение email</Text>
          <Text variant="body" tone="muted" style={styles.subtitle}>
            Мы отправили 6-значный код подтверждения на
          </Text>
          <Text variant="body" weight="800" style={styles.emailLabel} testID="verify-email-label">
            {email}
          </Text>

          {/* dev hint — visible only in preview/dev mode */}
          {devCode ? (
            <View style={styles.devHint} testID="verify-dev-hint">
              <Ionicons name="bug-outline" size={14} color={colors.brand} />
              <Text variant="caption" tone="muted">
                Dev-режим: код <Text weight="900" style={{ color: colors.brand, letterSpacing: 2 }}>{devCode}</Text>
              </Text>
            </View>
          ) : null}

          {/* 6-cell input */}
          <View style={styles.codeRow}>
            {digits.map((d, i) => (
              <TextInput
                key={i}
                ref={(ref) => { inputRefs.current[i] = ref; }}
                style={[
                  styles.codeCell,
                  d ? styles.codeCellFilled : null,
                  error ? styles.codeCellError : null,
                ]}
                value={d}
                onChangeText={(v) => handleDigitChange(i, v)}
                onKeyPress={({ nativeEvent }) => handleKeyPress(i, nativeEvent.key)}
                keyboardType="number-pad"
                maxLength={1}
                textContentType="oneTimeCode"
                autoComplete={Platform.OS === 'ios' ? 'one-time-code' : 'sms-otp'}
                editable={!verifying}
                selectTextOnFocus
                testID={`verify-digit-${i}`}
              />
            ))}
          </View>

          {error ? (
            <Text variant="caption" style={styles.errorText} testID="verify-error">
              {error}
            </Text>
          ) : null}

          {verifying && (
            <View style={{ alignItems: 'center', marginTop: 8 }}>
              <ActivityIndicator color={colors.brand} />
            </View>
          )}

          {/* Resend */}
          <View style={styles.resendBlock}>
            {timer > 0 ? (
              <Text variant="caption" tone="muted">
                Отправить код повторно через{' '}
                <Text weight="800" style={{ color: colors.text }}>00:{String(timer).padStart(2, '0')}</Text>
              </Text>
            ) : (
              <TouchableOpacity onPress={handleResend} disabled={resending} testID="verify-resend-btn">
                <Text variant="body" weight="700" style={{ color: colors.brand }}>
                  {resending ? 'Отправляем...' : 'Отправить код повторно'}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Recovery paths */}
          <View style={styles.recoveryBlock}>
            <Text variant="caption" tone="muted" style={{ marginBottom: 10 }}>
              Не получили код?
            </Text>
            <TouchableOpacity
              style={styles.recoveryRow}
              onPress={handleChangeEmail}
              testID="verify-change-email-btn"
            >
              <Ionicons name="create-outline" size={18} color={colors.text} />
              <Text variant="body" weight="600">Изменить email</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} style={{ marginLeft: 'auto' }} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.recoveryRow}
              onPress={() => router.push('/support')}
              testID="verify-support-btn"
            >
              <Ionicons name="help-circle-outline" size={18} color={colors.text} />
              <Text variant="body" weight="600">Связаться с поддержкой</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} style={{ marginLeft: 'auto' }} />
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: any, isDark: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    scroll: { flexGrow: 1, paddingHorizontal: 20, paddingBottom: 32 },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 14,
    },
    backButton: {
      width: 44, height: 44, borderRadius: 22,
      backgroundColor: isDark ? '#1F232A' : '#F1F3F5',
      alignItems: 'center', justifyContent: 'center',
    },
    iconCircle: {
      width: 72, height: 72, borderRadius: 36,
      backgroundColor: 'rgba(245, 184, 0, 0.12)',
      alignSelf: 'center',
      alignItems: 'center', justifyContent: 'center',
      marginTop: 16, marginBottom: 18,
    },
    title: { fontSize: 26, fontWeight: '900', color: colors.text, textAlign: 'center' },
    subtitle: { textAlign: 'center', marginTop: 8 },
    emailLabel: { textAlign: 'center', marginTop: 4, color: colors.text },
    devHint: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'center',
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: 'rgba(245, 184, 0, 0.10)',
      borderWidth: 1,
      borderColor: 'rgba(245, 184, 0, 0.35)',
      marginTop: 14,
    },
    codeRow: {
      flexDirection: 'row',
      gap: 8,
      justifyContent: 'center',
      marginTop: 22,
    },
    codeCell: {
      width: 46,
      height: 56,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: isDark ? '#22262E' : '#E5E7EB',
      backgroundColor: isDark ? '#191C22' : '#F4F5F7',
      textAlign: 'center',
      fontSize: 24,
      fontWeight: '800',
      color: colors.text,
    },
    codeCellFilled: { borderColor: colors.brand, backgroundColor: 'rgba(245, 184, 0, 0.05)' },
    codeCellError: { borderColor: '#EF4444' },
    errorText: { textAlign: 'center', color: '#EF4444', marginTop: 12 },
    resendBlock: { alignItems: 'center', marginTop: 22 },
    recoveryBlock: {
      marginTop: 32,
      backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
      borderRadius: 14,
      padding: 14,
    },
    recoveryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: isDark ? '#22262E' : '#E5E7EB',
    },
  });
