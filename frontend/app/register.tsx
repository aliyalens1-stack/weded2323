import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  ActivityIndicator,
  Modal,
  Linking,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as LinkingExpo from 'expo-linking';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, FontAwesome } from '@expo/vector-icons';
import { useThemeContext } from '../src/context/ThemeContext';
import { authAPI } from '../src/services/api';
import Brand from '../src/components/Brand';
import Text from '../src/components/ui/Text';

const REF_CODE_KEY = 'pending_referral_code';
const PENDING_REG_KEY = 'pending_registration';
const GOOGLE_AUTH_URL = 'https://auth.emergentagent.com/?redirect=';

// ─── password validation rules — must match backend /api/auth/v2 ───
type RuleKey = 'length' | 'lower' | 'upper' | 'digit' | 'special' | 'match';
const RULES: { key: RuleKey; label: string; test: (pw: string, confirm: string) => boolean }[] = [
  { key: 'length',  label: 'Минимум 8 символов',   test: (p) => p.length >= 8 },
  { key: 'lower',   label: 'Строчная буква (a-z)', test: (p) => /[a-z]/.test(p) },
  { key: 'upper',   label: 'Заглавная буква (A-Z)', test: (p) => /[A-Z]/.test(p) },
  { key: 'digit',   label: 'Цифра (0-9)',           test: (p) => /\d/.test(p) },
  { key: 'special', label: 'Спецсимвол (!@#$…)',    test: (p) => /[^A-Za-z0-9]/.test(p) },
  { key: 'match',   label: 'Пароли совпадают',      test: (p, c) => p.length > 0 && p === c },
];

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function RegisterScreen() {
  const { colors, isDark } = useThemeContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ role?: string }>();
  const intentRole = params.role === 'provider' ? 'provider_owner' : 'customer';
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [referralCode, setReferralCode] = useState('');
  const [referralLocked, setReferralLocked] = useState(false);
  const [referralExpanded, setReferralExpanded] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [focused, setFocused] = useState<string | null>(null);

  // Captured referral from /invite/:code (Sprint 29).
  useEffect(() => {
    (async () => {
      const stored = await AsyncStorage.getItem(REF_CODE_KEY);
      if (stored) {
        setReferralCode(stored);
        setReferralLocked(true);
        setReferralExpanded(true);
      }
    })();
  }, []);

  // live rule states
  const ruleStates = useMemo(
    () => RULES.map((r) => ({ ...r, pass: r.test(password, confirm) })),
    [password, confirm]
  );
  const allRulesPass = ruleStates.every((r) => r.pass);
  const emailValid = EMAIL_RE.test(email.trim());
  const formReady =
    firstName.trim().length > 0 &&
    emailValid &&
    allRulesPass &&
    acceptTerms;

  const inputState = (field: string, isValid: boolean, hasValue: boolean) => {
    if (focused === field) return 'focus';
    if (touched[field] && !isValid && hasValue) return 'invalid';
    if (touched[field] && isValid && hasValue) return 'valid';
    return 'idle';
  };

  const handleEmailContinue = async () => {
    setTouched({ firstName: true, email: true, password: true, confirm: true, terms: true });
    if (!formReady) {
      if (!acceptTerms) {
        Alert.alert('Согласие', 'Необходимо принять Условия и Политику конфиденциальности.');
      }
      return;
    }
    setLoading(true);
    try {
      const resp = await authAPI.v2RegisterStart({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim().toLowerCase(),
        password,
        role: intentRole,
        referralCode: referralCode ? referralCode.toUpperCase().trim() : undefined,
      });
      // Persist for refresh / deep-link survive.
      await AsyncStorage.setItem(
        PENDING_REG_KEY,
        JSON.stringify({
          verificationId: resp.data.verificationId,
          email: email.trim().toLowerCase(),
          role: intentRole,
          devCode: resp.data.devCode,
          startedAt: Date.now(),
        })
      );
      router.push({
        pathname: '/verify-email',
        params: {
          verificationId: resp.data.verificationId,
          email: email.trim().toLowerCase(),
          role: intentRole,
          devCode: resp.data.devCode || '',
        },
      });
    } catch (error: any) {
      const status = error?.response?.status;
      const data = error?.response?.data;
      let msg = data?.message || 'Не удалось начать регистрацию';
      if (status === 409) {
        msg = 'Этот email уже зарегистрирован. Попробуйте войти.';
      } else if (status === 400 && data?.details?.failed) {
        msg = 'Пароль не отвечает требованиям.';
      }
      Alert.alert('Ошибка', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setGoogleLoading(true);
    try {
      const isWeb = Platform.OS === 'web';
      const redirectUrl =
        isWeb && typeof window !== 'undefined'
          ? `${window.location.origin}/`
          : LinkingExpo.createURL('auth');
      const authUrl = `${GOOGLE_AUTH_URL}${encodeURIComponent(redirectUrl)}`;

      if (isWeb) {
        if (typeof window !== 'undefined') {
          window.location.href = authUrl;
        }
        return;
      }

      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
      if (result.type !== 'success' || !result.url) {
        setGoogleLoading(false);
        return;
      }
      // Parse session_id from hash or query.
      const url = result.url;
      const hash = url.includes('#') ? url.substring(url.indexOf('#') + 1) : '';
      const query = url.includes('?') ? url.substring(url.indexOf('?') + 1, url.includes('#') ? url.indexOf('#') : undefined) : '';
      const params = new URLSearchParams(hash || query);
      const sessionId = params.get('session_id');
      if (!sessionId) {
        Alert.alert('Ошибка', 'Не удалось получить сессию от Google.');
        setGoogleLoading(false);
        return;
      }
      // Get profile + session_token from Emergent.
      const profileResp = await fetch(
        'https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data',
        { headers: { 'X-Session-ID': sessionId } }
      );
      const profile = await profileResp.json();
      if (!profile?.session_token) {
        Alert.alert('Ошибка', 'Не удалось получить токен сессии.');
        setGoogleLoading(false);
        return;
      }
      // Exchange Emergent session for our JWT.
      const resp = await authAPI.googleSession(profile.session_token, intentRole);
      const { accessToken } = resp.data;
      await AsyncStorage.setItem('auth_token', accessToken);
      router.replace('/(tabs)');
    } catch (error: any) {
      console.error('[google-auth] error:', error);
      Alert.alert('Ошибка', 'Не удалось войти через Google.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleApple = () => {
    Alert.alert(
      'Apple Sign-In',
      'Вход через Apple доступен только в нативной сборке приложения для iOS. Используйте Google или Email.'
    );
  };

  // ─── render ──────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.container} testID="register-screen">
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* back + logo */}
          <View style={styles.headerRow}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => router.back()}
              testID="register-back-btn"
            >
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </TouchableOpacity>
            <Brand height={26} testID="register-logo" />
            <View style={{ width: 44 }} />
          </View>

          <Text variant="h1" style={styles.title} testID="register-title">
            Регистрация
          </Text>
          <Text variant="body" tone="muted" style={styles.subtitle}>
            Создайте аккаунт за минуту
          </Text>

          {/* SOCIAL AUTH */}
          <View style={styles.socialBlock}>
            <TouchableOpacity
              style={[styles.socialButton, styles.googleButton]}
              onPress={handleGoogle}
              disabled={googleLoading}
              testID="register-google-btn"
              activeOpacity={0.85}
            >
              {googleLoading ? (
                <ActivityIndicator color="#0F1115" />
              ) : (
                <>
                  <FontAwesome name="google" size={18} color="#0F1115" />
                  <Text style={styles.socialButtonText}>Войти через Google</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.socialButton, styles.appleButton]}
              onPress={handleApple}
              testID="register-apple-btn"
              activeOpacity={0.85}
            >
              <Ionicons name="logo-apple" size={20} color="#fff" />
              <Text style={[styles.socialButtonText, { color: '#fff' }]}>Войти через Apple</Text>
            </TouchableOpacity>
          </View>

          {/* OR separator */}
          <View style={styles.orRow}>
            <View style={styles.orLine} />
            <Text variant="caption" tone="muted" style={styles.orText}>ИЛИ ПО EMAIL</Text>
            <View style={styles.orLine} />
          </View>

          {/* FORM */}
          <View style={styles.form}>
            {/* Name row */}
            <View style={styles.row}>
              <Field
                styles={styles}
                colors={colors}
                state={inputState('firstName', firstName.trim().length > 0, firstName.length > 0)}
                style={{ flex: 1 }}
                placeholder="Имя *"
                value={firstName}
                onChangeText={setFirstName}
                onFocus={() => setFocused('firstName')}
                onBlur={() => { setFocused(null); setTouched((t) => ({ ...t, firstName: true })); }}
                testID="register-firstname-input"
              />
              <Field
                styles={styles}
                colors={colors}
                state={focused === 'lastName' ? 'focus' : 'idle'}
                style={{ flex: 1 }}
                placeholder="Фамилия"
                value={lastName}
                onChangeText={setLastName}
                onFocus={() => setFocused('lastName')}
                onBlur={() => setFocused(null)}
                testID="register-lastname-input"
              />
            </View>

            <Field
              styles={styles}
              colors={colors}
              state={inputState('email', emailValid, email.length > 0)}
              icon="mail-outline"
              placeholder="Email *"
              value={email}
              onChangeText={setEmail}
              onFocus={() => setFocused('email')}
              onBlur={() => { setFocused(null); setTouched((t) => ({ ...t, email: true })); }}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              testID="register-email-input"
            />

            <Field
              styles={styles}
              colors={colors}
              state={inputState('password', allRulesPass, password.length > 0)}
              icon="lock-closed-outline"
              placeholder="Пароль *"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              onFocus={() => setFocused('password')}
              onBlur={() => { setFocused(null); setTouched((t) => ({ ...t, password: true })); }}
              rightIcon={showPassword ? 'eye-off-outline' : 'eye-outline'}
              onRightPress={() => setShowPassword((v) => !v)}
              testID="register-password-input"
            />

            <Field
              styles={styles}
              colors={colors}
              state={inputState('confirm', password.length > 0 && password === confirm, confirm.length > 0)}
              icon="lock-closed-outline"
              placeholder="Повторите пароль *"
              value={confirm}
              onChangeText={setConfirm}
              secureTextEntry={!showConfirm}
              onFocus={() => setFocused('confirm')}
              onBlur={() => { setFocused(null); setTouched((t) => ({ ...t, confirm: true })); }}
              rightIcon={showConfirm ? 'eye-off-outline' : 'eye-outline'}
              onRightPress={() => setShowConfirm((v) => !v)}
              testID="register-confirm-input"
            />

            {/* Live rules block */}
            {(password.length > 0 || focused === 'password' || focused === 'confirm') && (
              <View style={styles.rulesBlock} testID="register-rules-block">
                {ruleStates.map((r) => (
                  <View key={r.key} style={styles.ruleRow}>
                    <Ionicons
                      name={r.pass ? 'checkmark-circle' : 'ellipse-outline'}
                      size={16}
                      color={r.pass ? '#22C55E' : colors.textMuted}
                    />
                    <Text
                      variant="caption"
                      style={[styles.ruleText, r.pass && styles.ruleTextPass]}
                    >
                      {r.label}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {/* Referral collapsible */}
            {referralLocked ? (
              <View style={styles.bonusBanner} testID="register-bonus-banner">
                <Ionicons name="gift" size={18} color={colors.brand} />
                <Text variant="caption" style={{ flex: 1, color: colors.text, lineHeight: 18 }}>
                  Применён код <Text weight="900" style={{ color: colors.brand }}>{referralCode}</Text> — бонус после первого заказа
                </Text>
              </View>
            ) : referralExpanded ? (
              <Field
                styles={styles}
                colors={colors}
                state={focused === 'referral' ? 'focus' : 'idle'}
                icon="gift-outline"
                placeholder="Реферальный код"
                value={referralCode}
                onChangeText={(v) => setReferralCode(v.toUpperCase())}
                autoCapitalize="characters"
                maxLength={12}
                onFocus={() => setFocused('referral')}
                onBlur={() => setFocused(null)}
                testID="register-referral-input"
              />
            ) : (
              <TouchableOpacity
                style={styles.refToggle}
                onPress={() => setReferralExpanded(true)}
                testID="register-referral-toggle"
              >
                <Ionicons name="gift-outline" size={16} color={colors.textMuted} />
                <Text variant="caption" tone="muted">У меня есть реферальный код</Text>
              </TouchableOpacity>
            )}

            {/* Terms checkbox */}
            <TouchableOpacity
              style={styles.termsRow}
              onPress={() => setAcceptTerms((v) => !v)}
              testID="register-terms-checkbox"
              activeOpacity={0.8}
            >
              <View style={[styles.checkbox, acceptTerms && styles.checkboxOn]}>
                {acceptTerms && <Ionicons name="checkmark" size={14} color={colors.onPrimary} />}
              </View>
              <Text variant="caption" style={styles.termsText}>
                Я принимаю{' '}
                <Text
                  weight="700"
                  style={styles.termsLink}
                  onPress={() => setTermsOpen(true)}
                >
                  Условия использования
                </Text>{' '}
                и{' '}
                <Text
                  weight="700"
                  style={styles.termsLink}
                  onPress={() => setTermsOpen(true)}
                >
                  Политику конфиденциальности
                </Text>
              </Text>
            </TouchableOpacity>

            {/* Continue button */}
            <TouchableOpacity
              style={[
                styles.continueButton,
                (!formReady || loading) && styles.continueButtonDisabled,
              ]}
              onPress={handleEmailContinue}
              disabled={!formReady || loading}
              testID="register-continue-btn"
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color="#0F1115" />
              ) : (
                <>
                  <Text weight="900" style={styles.continueButtonText}>Продолжить</Text>
                  <Ionicons name="arrow-forward" size={18} color="#0F1115" />
                </>
              )}
            </TouchableOpacity>

            {/* Trust anchors */}
            <View style={styles.trustAnchors} testID="register-trust">
              <TrustLine icon="shield-checkmark" text="Защищённая регистрация" colors={colors} />
              <TrustLine icon="people" text="Проверенные инспекторы" colors={colors} />
              <TrustLine icon="lock-closed" text="Escrow-защита платежей" colors={colors} />
            </View>
          </View>

          {/* login link */}
          <View style={styles.loginLink}>
            <Text variant="body" tone="muted">Уже есть аккаунт? </Text>
            <TouchableOpacity onPress={() => router.push('/login')} testID="register-login-link">
              <Text variant="body" weight="700" style={{ color: colors.brand }}>Войти</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Terms bottom sheet (Modal) */}
      <Modal
        visible={termsOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTermsOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text variant="h3" weight="900">Условия и Политика</Text>
              <TouchableOpacity onPress={() => setTermsOpen(false)} testID="terms-close">
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 480 }}>
              <Text variant="body" weight="800" style={styles.modalSection}>Условия использования</Text>
              <Text variant="caption" tone="muted" style={styles.modalText}>
                Используя A|SEARCH EXPERTS, вы соглашаетесь с правилами платформы. Мы предоставляем сервис
                предпродажной инспекции автомобилей через проверенных независимых экспертов. Платежи
                защищены через escrow до подтверждения выполнения работы.
              </Text>
              <Text variant="body" weight="800" style={styles.modalSection}>Политика конфиденциальности</Text>
              <Text variant="caption" tone="muted" style={styles.modalText}>
                Мы храним только необходимые данные (имя, email, история заказов) и не передаём их третьим
                лицам. Email используется для подтверждения регистрации, отчётов об инспекции и важных
                уведомлений. Вы можете удалить аккаунт в любой момент через настройки.
              </Text>
              <Text variant="caption" tone="muted" style={styles.modalText}>
                Полные тексты:{'  '}
                <Text
                  weight="700"
                  style={{ color: colors.brand }}
                  onPress={() => Linking.openURL('https://expo-dev-preview-12.preview.emergentagent.com/terms')}
                >
                  Terms
                </Text>
                {'   ·   '}
                <Text
                  weight="700"
                  style={{ color: colors.brand }}
                  onPress={() => Linking.openURL('https://expo-dev-preview-12.preview.emergentagent.com/privacy')}
                >
                  Privacy
                </Text>
              </Text>
            </ScrollView>
            <TouchableOpacity
              style={styles.modalAccept}
              onPress={() => { setAcceptTerms(true); setTermsOpen(false); }}
              testID="terms-accept"
            >
              <Text weight="900" style={{ color: '#0F1115' }}>Принять и продолжить</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ─── input component ────────────────────────────────────────────────
function Field({
  styles,
  colors,
  state,
  style,
  icon,
  rightIcon,
  onRightPress,
  ...rest
}: any) {
  const stateStyle =
    state === 'focus' ? styles.inputFocus
      : state === 'valid' ? styles.inputValid
      : state === 'invalid' ? styles.inputInvalid
      : null;
  return (
    <View style={[styles.inputContainer, stateStyle, style]}>
      {icon && <Ionicons name={icon} size={18} color={colors.textMuted} style={{ marginRight: 10 }} />}
      <TextInput
        style={styles.input}
        placeholderTextColor={colors.textMuted}
        {...rest}
      />
      {rightIcon && (
        <TouchableOpacity onPress={onRightPress}>
          <Ionicons name={rightIcon} size={18} color={colors.textMuted} />
        </TouchableOpacity>
      )}
      {state === 'valid' && !rightIcon && (
        <Ionicons name="checkmark-circle" size={18} color="#22C55E" />
      )}
    </View>
  );
}

function TrustLine({ icon, text, colors }: { icon: any; text: string; colors: any }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Ionicons name={icon} size={14} color={colors.brand} />
      <Text variant="caption" tone="muted">{text}</Text>
    </View>
  );
}

const makeStyles = (colors: any, isDark: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    scrollContent: { flexGrow: 1, paddingHorizontal: 20, paddingBottom: 32 },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 14,
    },
    backButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: isDark ? '#1F232A' : '#F1F3F5',
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: { fontSize: 30, fontWeight: '900', color: colors.text, marginTop: 8 },
    subtitle: { marginTop: 4, marginBottom: 20 },
    socialBlock: { gap: 10, marginBottom: 16 },
    socialButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      paddingVertical: 14,
      borderRadius: 14,
    },
    googleButton: { backgroundColor: '#FFFFFF' },
    appleButton: { backgroundColor: '#000000' },
    socialButtonText: { fontSize: 15, fontWeight: '700', color: '#0F1115' },
    orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 8 },
    orLine: { flex: 1, height: 1, backgroundColor: isDark ? '#22262E' : '#E5E7EB' },
    orText: { letterSpacing: 1.2 },
    form: { gap: 12, marginTop: 12 },
    row: { flexDirection: 'row', gap: 10 },
    inputContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: isDark ? '#191C22' : '#F4F5F7',
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: Platform.OS === 'ios' ? 14 : 6,
      borderWidth: 1,
      borderColor: isDark ? '#22262E' : '#E5E7EB',
    },
    inputFocus: {
      borderColor: colors.brand,
      shadowColor: colors.brand,
      shadowOpacity: isDark ? 0.35 : 0.18,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 0 },
      elevation: 3,
    },
    inputValid: { borderColor: '#22C55E' },
    inputInvalid: { borderColor: '#EF4444' },
    input: {
      flex: 1,
      fontSize: 15,
      color: colors.text,
      paddingVertical: Platform.OS === 'ios' ? 0 : 8,
    },
    rulesBlock: {
      backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
      borderRadius: 12,
      padding: 12,
      gap: 8,
    },
    ruleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    ruleText: { color: colors.textMuted },
    ruleTextPass: { color: colors.text },
    bonusBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 12,
      borderRadius: 12,
      backgroundColor: 'rgba(245, 184, 0, 0.10)',
      borderWidth: 1,
      borderColor: 'rgba(245, 184, 0, 0.35)',
    },
    refToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      alignSelf: 'flex-start',
      paddingVertical: 6,
    },
    termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 1.5,
      borderColor: colors.textMuted,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    checkboxOn: { backgroundColor: colors.brand, borderColor: colors.brand },
    termsText: { flex: 1, color: colors.textMuted, lineHeight: 19 },
    termsLink: { color: colors.brand, textDecorationLine: 'underline' },
    continueButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.brand,
      paddingVertical: 16,
      borderRadius: 14,
      marginTop: 4,
    },
    continueButtonDisabled: { opacity: 0.5 },
    continueButtonText: { fontSize: 16, color: '#0F1115' },
    trustAnchors: { gap: 6, marginTop: 14 },
    loginLink: { flexDirection: 'row', justifyContent: 'center', marginTop: 24 },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    modalSheet: {
      backgroundColor: colors.background,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      paddingHorizontal: 20,
      paddingBottom: 28,
      paddingTop: 8,
    },
    modalHandle: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      backgroundColor: colors.textMuted,
      borderRadius: 2,
      opacity: 0.4,
      marginBottom: 10,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 14,
    },
    modalSection: { marginTop: 12, marginBottom: 6, color: colors.text },
    modalText: { lineHeight: 20, marginBottom: 10 },
    modalAccept: {
      backgroundColor: colors.brand,
      paddingVertical: 14,
      borderRadius: 12,
      alignItems: 'center',
      marginTop: 14,
    },
  });
