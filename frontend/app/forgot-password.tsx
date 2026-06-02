import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useThemeContext } from '../src/context/ThemeContext';
import { api } from '../src/services/api';
import Brand from '../src/components/Brand';
import Text from '../src/components/ui/Text';

type Phase = 'email' | 'code' | 'password' | 'done';

const RULES = [
  { key: 'length',  label: 'Минимум 8 символов',   test: (p: string) => p.length >= 8 },
  { key: 'lower',   label: 'Строчная буква (a-z)', test: (p: string) => /[a-z]/.test(p) },
  { key: 'upper',   label: 'Заглавная буква (A-Z)', test: (p: string) => /[A-Z]/.test(p) },
  { key: 'digit',   label: 'Цифра (0-9)',           test: (p: string) => /\d/.test(p) },
  { key: 'special', label: 'Спецсимвол (!@#$…)',    test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const RESEND_SECONDS = 60;

export default function ForgotPasswordScreen() {
  const { colors, isDark } = useThemeContext();
  const router = useRouter();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);

  const [phase, setPhase] = useState<Phase>('email');
  const [email, setEmail] = useState('');
  const [resetId, setResetId] = useState('');
  const [devCode, setDevCode] = useState<string | undefined>();
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resetToken, setResetToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [timer, setTimer] = useState(0);

  const digitRefs = useRef<(TextInput | null)[]>([]);

  useEffect(() => {
    if (timer <= 0) return;
    const id = setInterval(() => setTimer((t) => (t > 0 ? t - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [timer]);

  // ─── Phase 1: email submit ───
  const submitEmail = async () => {
    setError('');
    if (!EMAIL_RE.test(email.trim())) {
      setError('Введите корректный email');
      return;
    }
    setLoading(true);
    try {
      const resp = await api.post('/auth/v2/password-reset/start', {
        email: email.trim().toLowerCase(),
      });
      setResetId(resp.data.resetId);
      setDevCode(resp.data.devCode);
      setTimer(RESEND_SECONDS);
      setPhase('code');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Не удалось отправить код');
    } finally {
      setLoading(false);
    }
  };

  // ─── Phase 2: code input ───
  const handleDigit = (idx: number, value: string) => {
    if (value.length > 1) {
      const cleaned = value.replace(/\D/g, '').slice(0, 6).split('');
      const next = ['', '', '', '', '', ''].map((_, i) => cleaned[i] || '');
      setDigits(next);
      const lastFilled = next.findIndex((d) => d === '');
      const focusIdx = lastFilled === -1 ? 5 : Math.max(0, lastFilled - 1);
      digitRefs.current[focusIdx]?.focus();
      return;
    }
    const digit = value.replace(/\D/g, '').slice(0, 1);
    const next = [...digits];
    next[idx] = digit;
    setDigits(next);
    setError('');
    if (digit && idx < 5) digitRefs.current[idx + 1]?.focus();
  };

  const verifyCode = async (codeOverride?: string) => {
    const code = codeOverride ?? digits.join('');
    if (code.length !== 6) return;
    setLoading(true);
    setError('');
    try {
      const resp = await api.post('/auth/v2/password-reset/verify', { resetId, code });
      setResetToken(resp.data.resetToken);
      setPhase('password');
    } catch (err: any) {
      const data = err?.response?.data;
      const code = data?.code;
      let msg = data?.message || 'Неверный код';
      if (code === 'INVALID_CODE' && typeof data?.details?.remainingAttempts === 'number') {
        msg = `Неверный код. Осталось попыток: ${data.details.remainingAttempts}`;
      } else if (code === 'EXPIRED') msg = 'Код истёк. Запросите новый.';
      else if (code === 'TOO_MANY_ATTEMPTS') msg = 'Слишком много попыток. Запросите новый код.';
      setError(msg);
      setDigits(['', '', '', '', '', '']);
      setTimeout(() => digitRefs.current[0]?.focus(), 50);
    } finally {
      setLoading(false);
    }
  };

  // Auto-verify when 6 digits filled
  useEffect(() => {
    if (digits.join('').length === 6 && !loading) {
      void verifyCode();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digits.join('')]);

  const resend = async () => {
    if (timer > 0 || loading) return;
    setLoading(true);
    setError('');
    try {
      const resp = await api.post('/auth/v2/password-reset/resend', { resetId });
      if (resp.data?.devCode) setDevCode(resp.data.devCode);
      setDigits(['', '', '', '', '', '']);
      setTimer(RESEND_SECONDS);
      Alert.alert('Готово', 'Новый код отправлен на ваш email.');
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.code === 'COOLDOWN' && data?.details?.retryInSeconds) {
        setTimer(data.details.retryInSeconds);
      }
      Alert.alert('Ошибка', data?.message || 'Не удалось отправить код повторно');
    } finally {
      setLoading(false);
    }
  };

  // ─── Phase 3: new password ───
  const ruleStates = RULES.map((r) => ({ ...r, pass: r.test(password) }));
  const allRulesPass = ruleStates.every((r) => r.pass);
  const passwordsMatch = password.length > 0 && password === confirm;
  const passwordReady = allRulesPass && passwordsMatch;

  const submitPassword = async () => {
    if (!passwordReady) return;
    setLoading(true);
    setError('');
    try {
      await api.post('/auth/v2/password-reset/confirm', {
        resetId, resetToken, password,
      });
      setPhase('done');
    } catch (err: any) {
      const data = err?.response?.data;
      let msg = data?.message || 'Не удалось установить пароль';
      if (data?.code === 'WEAK_PASSWORD') msg = 'Пароль не отвечает требованиям';
      else if (data?.code === 'EXPIRED') msg = 'Сессия истекла. Начните заново.';
      else if (data?.code === 'INVALID_TOKEN') msg = 'Сессия недействительна. Начните заново.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // ─── Phase 4: done ───
  if (phase === 'done') {
    return (
      <SafeAreaView style={styles.container} testID="forgot-done">
        <View style={styles.doneBox}>
          <View style={styles.successIcon}>
            <Ionicons name="checkmark-circle" size={64} color="#22C55E" />
          </View>
          <Text variant="h1" style={styles.doneTitle}>Пароль обновлён</Text>
          <Text variant="body" tone="muted" style={styles.doneSub}>
            Теперь вы можете войти с новым паролем.
          </Text>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => router.replace('/login')}
            testID="forgot-done-login-btn"
          >
            <Text weight="900" style={styles.primaryBtnText}>Войти</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ─── Render shared shell ───
  return (
    <SafeAreaView style={styles.container} testID={`forgot-${phase}-screen`}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => (phase === 'email' ? router.back() : setPhase('email'))}
              testID="forgot-back-btn"
            >
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </TouchableOpacity>
            <Brand height={24} />
            <View style={{ width: 44 }} />
          </View>

          {/* Step indicator */}
          <View style={styles.steps}>
            {(['email', 'code', 'password'] as Phase[]).map((p, i) => (
              <View key={p} style={styles.stepItem}>
                <View
                  style={[
                    styles.stepDot,
                    phase === p && styles.stepDotActive,
                    (['email', 'code', 'password'] as Phase[]).indexOf(phase) > i && styles.stepDotDone,
                  ]}
                >
                  <Text variant="caption" weight="900" style={{ color: '#0F1115' }}>{i + 1}</Text>
                </View>
                {i < 2 && <View style={styles.stepLine} />}
              </View>
            ))}
          </View>

          {phase === 'email' && (
            <>
              <View style={styles.iconCircle}>
                <Ionicons name="key-outline" size={32} color={colors.brand} />
              </View>
              <Text variant="h1" style={styles.title}>Забыли пароль?</Text>
              <Text variant="body" tone="muted" style={styles.subtitle}>
                Введите email — отправим код для сброса пароля.
              </Text>
              <View style={styles.inputContainer}>
                <Ionicons name="mail-outline" size={18} color={colors.textMuted} style={{ marginRight: 10 }} />
                <TextInput
                  style={styles.input}
                  placeholder="Email"
                  placeholderTextColor={colors.textMuted}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  testID="forgot-email-input"
                />
              </View>
              {error ? <Text variant="caption" style={styles.errorText}>{error}</Text> : null}
              <TouchableOpacity
                style={[styles.primaryBtn, (!email || loading) && styles.primaryBtnDisabled]}
                onPress={submitEmail}
                disabled={!email || loading}
                testID="forgot-email-submit-btn"
              >
                {loading ? <ActivityIndicator color="#0F1115" /> : (
                  <Text weight="900" style={styles.primaryBtnText}>Отправить код</Text>
                )}
              </TouchableOpacity>
            </>
          )}

          {phase === 'code' && (
            <>
              <View style={styles.iconCircle}>
                <Ionicons name="mail-open" size={32} color={colors.brand} />
              </View>
              <Text variant="h1" style={styles.title}>Введите код</Text>
              <Text variant="body" tone="muted" style={styles.subtitle}>
                Код отправлен на
              </Text>
              <Text variant="body" weight="800" style={styles.emailHighlight}>{email}</Text>
              {devCode ? (
                <View style={styles.devHint} testID="forgot-dev-hint">
                  <Ionicons name="bug-outline" size={14} color={colors.brand} />
                  <Text variant="caption" tone="muted">
                    Dev-режим: код <Text weight="900" style={{ color: colors.brand, letterSpacing: 2 }}>{devCode}</Text>
                  </Text>
                </View>
              ) : null}

              <View style={styles.codeRow}>
                {digits.map((d, i) => (
                  <TextInput
                    key={i}
                    ref={(ref) => { digitRefs.current[i] = ref; }}
                    style={[
                      styles.codeCell,
                      d ? styles.codeCellFilled : null,
                      error ? styles.codeCellError : null,
                    ]}
                    value={d}
                    onChangeText={(v) => handleDigit(i, v)}
                    onKeyPress={({ nativeEvent }) => {
                      if (nativeEvent.key === 'Backspace' && !digits[i] && i > 0) {
                        digitRefs.current[i - 1]?.focus();
                      }
                    }}
                    keyboardType="number-pad"
                    maxLength={1}
                    textContentType="oneTimeCode"
                    autoComplete={Platform.OS === 'ios' ? 'one-time-code' : 'sms-otp'}
                    editable={!loading}
                    selectTextOnFocus
                    testID={`forgot-digit-${i}`}
                  />
                ))}
              </View>
              {error ? <Text variant="caption" style={styles.errorText}>{error}</Text> : null}
              {loading && <View style={{ alignItems: 'center', marginTop: 8 }}><ActivityIndicator color={colors.brand} /></View>}

              <View style={{ alignItems: 'center', marginTop: 18 }}>
                {timer > 0 ? (
                  <Text variant="caption" tone="muted">
                    Отправить код повторно через{' '}
                    <Text weight="800" style={{ color: colors.text }}>00:{String(timer).padStart(2, '0')}</Text>
                  </Text>
                ) : (
                  <TouchableOpacity onPress={resend} testID="forgot-resend-btn">
                    <Text variant="body" weight="700" style={{ color: colors.brand }}>Отправить код повторно</Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}

          {phase === 'password' && (
            <>
              <View style={styles.iconCircle}>
                <Ionicons name="lock-closed-outline" size={32} color={colors.brand} />
              </View>
              <Text variant="h1" style={styles.title}>Новый пароль</Text>
              <Text variant="body" tone="muted" style={styles.subtitle}>
                Придумайте пароль для входа.
              </Text>

              <View style={styles.inputContainer}>
                <Ionicons name="lock-closed-outline" size={18} color={colors.textMuted} style={{ marginRight: 10 }} />
                <TextInput
                  style={styles.input}
                  placeholder="Новый пароль"
                  placeholderTextColor={colors.textMuted}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  testID="forgot-new-password-input"
                />
                <TouchableOpacity onPress={() => setShowPassword((v) => !v)}>
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={18} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              <View style={styles.inputContainer}>
                <Ionicons name="lock-closed-outline" size={18} color={colors.textMuted} style={{ marginRight: 10 }} />
                <TextInput
                  style={styles.input}
                  placeholder="Повторите пароль"
                  placeholderTextColor={colors.textMuted}
                  value={confirm}
                  onChangeText={setConfirm}
                  secureTextEntry={!showPassword}
                  testID="forgot-confirm-password-input"
                />
                {passwordsMatch && (
                  <Ionicons name="checkmark-circle" size={18} color="#22C55E" />
                )}
              </View>

              <View style={styles.rulesBlock}>
                {ruleStates.map((r) => (
                  <View key={r.key} style={styles.ruleRow}>
                    <Ionicons
                      name={r.pass ? 'checkmark-circle' : 'ellipse-outline'}
                      size={16}
                      color={r.pass ? '#22C55E' : colors.textMuted}
                    />
                    <Text variant="caption" style={r.pass ? styles.ruleTextPass : styles.ruleText}>{r.label}</Text>
                  </View>
                ))}
                <View style={styles.ruleRow}>
                  <Ionicons
                    name={passwordsMatch ? 'checkmark-circle' : 'ellipse-outline'}
                    size={16}
                    color={passwordsMatch ? '#22C55E' : colors.textMuted}
                  />
                  <Text variant="caption" style={passwordsMatch ? styles.ruleTextPass : styles.ruleText}>Пароли совпадают</Text>
                </View>
              </View>

              {error ? <Text variant="caption" style={styles.errorText}>{error}</Text> : null}

              <TouchableOpacity
                style={[styles.primaryBtn, (!passwordReady || loading) && styles.primaryBtnDisabled]}
                onPress={submitPassword}
                disabled={!passwordReady || loading}
                testID="forgot-password-submit-btn"
              >
                {loading ? <ActivityIndicator color="#0F1115" /> : (
                  <Text weight="900" style={styles.primaryBtnText}>Установить пароль</Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: any, isDark: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    scroll: { padding: 20, paddingBottom: 40 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
    backButton: {
      width: 44, height: 44, borderRadius: 22,
      backgroundColor: isDark ? '#1F232A' : '#F1F3F5',
      alignItems: 'center', justifyContent: 'center',
    },
    steps: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 16,
      marginBottom: 12,
    },
    stepItem: { flexDirection: 'row', alignItems: 'center' },
    stepDot: {
      width: 28, height: 28, borderRadius: 14,
      backgroundColor: isDark ? '#22262E' : '#E5E7EB',
      alignItems: 'center', justifyContent: 'center',
    },
    stepDotActive: { backgroundColor: colors.brand },
    stepDotDone: { backgroundColor: '#22C55E' },
    stepLine: { width: 32, height: 2, backgroundColor: isDark ? '#22262E' : '#E5E7EB', marginHorizontal: 4 },
    iconCircle: {
      width: 72, height: 72, borderRadius: 36,
      backgroundColor: 'rgba(245, 184, 0, 0.12)',
      alignSelf: 'center', alignItems: 'center', justifyContent: 'center',
      marginTop: 8, marginBottom: 16,
    },
    title: { fontSize: 26, fontWeight: '900', color: colors.text, textAlign: 'center' },
    subtitle: { textAlign: 'center', marginTop: 8 },
    emailHighlight: { textAlign: 'center', marginTop: 4, color: colors.text },
    inputContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: isDark ? '#191C22' : '#F4F5F7',
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: Platform.OS === 'ios' ? 14 : 6,
      borderWidth: 1,
      borderColor: isDark ? '#22262E' : '#E5E7EB',
      marginTop: 14,
    },
    input: { flex: 1, fontSize: 15, color: colors.text, paddingVertical: Platform.OS === 'ios' ? 0 : 8 },
    codeRow: { flexDirection: 'row', gap: 8, justifyContent: 'center', marginTop: 22 },
    codeCell: {
      width: 46, height: 56, borderRadius: 12,
      borderWidth: 1.5,
      borderColor: isDark ? '#22262E' : '#E5E7EB',
      backgroundColor: isDark ? '#191C22' : '#F4F5F7',
      textAlign: 'center', fontSize: 24, fontWeight: '800', color: colors.text,
    },
    codeCellFilled: { borderColor: colors.brand, backgroundColor: 'rgba(245, 184, 0, 0.05)' },
    codeCellError: { borderColor: '#EF4444' },
    devHint: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      alignSelf: 'center', paddingHorizontal: 10, paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: 'rgba(245, 184, 0, 0.10)',
      borderWidth: 1, borderColor: 'rgba(245, 184, 0, 0.35)',
      marginTop: 14,
    },
    rulesBlock: {
      backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
      borderRadius: 12, padding: 12, gap: 8, marginTop: 14,
    },
    ruleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    ruleText: { color: colors.textMuted },
    ruleTextPass: { color: colors.text },
    errorText: { textAlign: 'center', color: '#EF4444', marginTop: 12 },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.brand,
      paddingVertical: 16, borderRadius: 14, marginTop: 18,
    },
    primaryBtnDisabled: { opacity: 0.5 },
    primaryBtnText: { fontSize: 16, color: '#0F1115' },
    doneBox: { flex: 1, padding: 32, alignItems: 'center', justifyContent: 'center', gap: 16 },
    successIcon: {
      width: 96, height: 96, borderRadius: 48,
      backgroundColor: 'rgba(34, 197, 94, 0.10)',
      alignItems: 'center', justifyContent: 'center',
    },
    doneTitle: { fontSize: 28, fontWeight: '900', color: colors.text, textAlign: 'center' },
    doneSub: { textAlign: 'center', maxWidth: 320 },
  });
