/**
 * SuccessModal — confirmation dialog after a successful request publish.
 *
 * Two CTAs: "Open request" / "Back to feed".
 */
import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useThemeContext } from '../../context/ThemeContext';

type Props = {
  visible: boolean;
  onOpenRequest: () => void;
  onBackToFeed: () => void;
};

export function PublishSuccessModal({ visible, onOpenRequest, onBackToFeed }: Props) {
  const { t } = useTranslation();
  const { colors } = useThemeContext();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onBackToFeed}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.icon, { backgroundColor: '#22c55e22' }]}>
            <Ionicons name="checkmark-circle" size={36} color="#22c55e" />
          </View>
          <Text style={[styles.title, { color: colors.text }]}>
            {t('service_marketplace.create_published_title')}
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            {t('service_marketplace.create_published_body')}
          </Text>
          <TouchableOpacity
            testID="success-open"
            onPress={onOpenRequest}
            style={[styles.cta, { backgroundColor: colors.primary }]}
            activeOpacity={0.85}
          >
            <Text style={[styles.ctaText, { color: '#000' }]}>
              {t('service_marketplace.success_open_request')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="success-feed"
            onPress={onBackToFeed}
            style={[styles.cta, styles.ctaOutline, { borderColor: colors.primary }]}
            activeOpacity={0.85}
          >
            <Text style={[styles.ctaText, { color: colors.primary }]}>
              {t('service_marketplace.success_back_feed')}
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
  icon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  title: { fontSize: 19, fontWeight: '800', textAlign: 'center', marginBottom: 6 },
  body: { fontSize: 13, textAlign: 'center', lineHeight: 19, marginBottom: 18 },
  cta: { alignSelf: 'stretch', paddingVertical: 13, borderRadius: 12, alignItems: 'center', marginTop: 8 },
  ctaOutline: { backgroundColor: 'transparent', borderWidth: 1 },
  ctaText: { fontSize: 14, fontWeight: '700' },
});
