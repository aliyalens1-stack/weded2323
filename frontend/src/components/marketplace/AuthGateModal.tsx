/**
 * AuthGateModal — reusable modal that prompts guests to sign in / register.
 *
 * Used by:
 *   • Marketplace «+» create button (guest)
 *   • Marketplace `/create` direct-link guard
 *   • Any future flow that requires auth
 */
import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useThemeContext } from '../../context/ThemeContext';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Optional override copy. Defaults to marketplace create-gate copy. */
  title?: string;
  body?: string;
  /** Where Login/Register navigate (defaults to /login + /register). */
  loginPath?: string;
  registerPath?: string;
  /** Use `replace` instead of `push` (e.g. from /create direct-link). */
  replace?: boolean;
};

export function AuthGateModal({
  visible,
  onClose,
  title,
  body,
  loginPath = '/login',
  registerPath = '/register',
  replace = false,
}: Props) {
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useThemeContext();

  const go = (path: string) => {
    onClose();
    if (replace) router.replace(path as any);
    else router.push(path as any);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.icon, { backgroundColor: colors.primary + '22' }]}>
            <Ionicons name="person-add" size={28} color={colors.primary} />
          </View>
          <Text style={[styles.title, { color: colors.text }]}>
            {title ?? t('service_marketplace.create_gate_title')}
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            {body ?? t('service_marketplace.create_gate_body')}
          </Text>
          <TouchableOpacity
            testID="auth-gate-login"
            onPress={() => go(loginPath)}
            style={[styles.cta, { backgroundColor: colors.primary }]}
            activeOpacity={0.85}
          >
            <Text style={[styles.ctaText, { color: '#000' }]}>
              {t('service_marketplace.auth_login')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="auth-gate-register"
            onPress={() => go(registerPath)}
            style={[styles.cta, styles.ctaSecondary, { borderColor: colors.primary, marginTop: 8 }]}
            activeOpacity={0.85}
          >
            <Text style={[styles.ctaText, { color: colors.primary }]}>
              {t('service_marketplace.auth_register')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="auth-gate-close"
            onPress={onClose}
            style={styles.cancelBtn}
            activeOpacity={0.7}
          >
            <Text style={[styles.cancelText, { color: colors.textSecondary }]}>
              {t('common.cancel')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  sheet: { width: '100%', borderRadius: 18, padding: 22, borderWidth: 1, alignItems: 'center' },
  icon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  title: { fontSize: 18, fontWeight: '800', textAlign: 'center', marginBottom: 6 },
  body: { fontSize: 13, textAlign: 'center', lineHeight: 19, marginBottom: 18 },
  cta: { alignSelf: 'stretch', paddingVertical: 13, borderRadius: 12, alignItems: 'center' },
  ctaSecondary: { backgroundColor: 'transparent', borderWidth: 1 },
  ctaText: { fontSize: 14, fontWeight: '700' },
  cancelBtn: { marginTop: 12, paddingVertical: 8 },
  cancelText: { fontSize: 13, fontWeight: '600' },
});
