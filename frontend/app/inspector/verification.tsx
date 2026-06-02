/**
 * Inspector Verification — minimal but complete anti-fraud verification.
 *
 * Required documents (4):
 *   • businessRegistration — Gewerbeanmeldung (proves real business)
 *   • insurance            — Haftpflicht (covers customer risk)
 *   • taxId                — Steuer-ID/USt-IdNr (required for payouts)
 *   • toolsProof           — workshop/tools photo (proves real operation)
 *
 * Status vocabulary (matches backend Sprint 3 normalisation):
 *   missing | uploaded | pending_review | approved | rejected
 *   | needs_resubmission | expired
 *
 * UX guarantees:
 *   • Titles + status badges translate live with current language.
 *   • Long status text never squeezes the title (badge sits below header).
 *   • Upload feedback is inline (toast banner) + Alert fallback.
 *   • A summary block on top tells the user exactly what's needed next.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator,
  Alert, RefreshControl, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';

import { useAuth } from '../../src/context/AuthContext';
import { api } from '../../src/services/api';

type DocStatus =
  | 'missing' | 'uploaded' | 'pending_review'
  | 'approved' | 'rejected' | 'needs_resubmission' | 'expired';

interface VerifDoc {
  id: string | null;
  kind: string;
  status: DocStatus;
  fileName?: string | null;
  mimeType?: string | null;
  note?: string | null;
  uploadedAt?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  rejectionNote?: string | null;
}

interface VerifResponse {
  documents: VerifDoc[];
  totalRequired: number;
  verifiedCount: number;
  approvedCount: number;
  rejectedCount: number;
  pendingCount: number;
  overallStatus: 'verified' | 'partial' | 'incomplete';
}

const REASON_KEY: Record<string, string> = {
  document_blurry: 'inspector.foto_nechetkoe',
  document_expired: 'inspector.dokument_prosrochen',
  wrong_document_type: 'inspector.nevernyj_tip_dokumenta',
  name_mismatch: 'inspector.imya_ne_sovpadaet',
  incomplete_scan: 'inspector.nepolnoe_skanirovanie',
  low_quality: 'inspector.nizkoe_kachestvo',
  suspicious: 'inspector.podozritelnye_dannye',
  other: 'inspector.drugoe',
};

export default function InspectorVerificationScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const [data, setData] = useState<VerifResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const role = (user?.role || '').toString();
  const isProvider = role === 'provider' || role.startsWith('provider');

  // Localised labels — recomputed when language changes (lng dep) so the UI
  // never gets stuck on a stale locale (the previous module-level cache had
  // this exact bug — title and badge would render in DE on a RU screen).
  const KIND_LABEL = useMemo<Record<string, string>>(() => ({
    businessRegistration: t('inspector.registraciya_biznesa'),
    insurance:            t('inspector.strahovka'),
    taxId:                t('inspector.nalogovyj_nomer'),
    toolsProof:           t('inspector.podtverzhdenie_instrumentov'),
  }), [t, i18n.language]);

  const KIND_HINT: Record<string, string> = useMemo(() => ({
    businessRegistration: t('inspector.hint_business_reg', {
      defaultValue: 'Gewerbeanmeldung / выписка из реестра ИП — PDF или фото',
    }),
    insurance: t('inspector.hint_insurance', {
      defaultValue: 'Полис страхования профессиональной ответственности',
    }),
    taxId: t('inspector.hint_tax', {
      defaultValue: 'Steuer-ID или USt-IdNr — нужно для выплат',
    }),
    toolsProof: t('inspector.hint_tools', {
      defaultValue: 'Фото вашей мастерской или ключевых инструментов',
    }),
  }), [t, i18n.language]);

  const STATUS_TONE = useMemo<Record<DocStatus, { label: string; fg: string; bg: string; border: string }>>(() => ({
    missing:            { label: t('inspector.ozhidaet_dokumentacii'), fg: '#A1A1AA', bg: '#1F1F22', border: '#3F3F46' },
    uploaded:           { label: t('inspector.otpravleno'),            fg: '#fde68a', bg: '#1F1908', border: '#a16207' },
    pending_review:     { label: t('inspector.ozhidaet_proverki'),     fg: '#fde68a', bg: '#1F1908', border: '#a16207' },
    approved:           { label: t('inspector.podtverzhdeno'),         fg: '#bbf7d0', bg: '#0a1a0c', border: '#14532d' },
    rejected:           { label: t('inspector.dop_obzor'),             fg: '#fde68a', bg: '#1F1908', border: '#a16207' },
    needs_resubmission: { label: t('inspector.dop_obzor'),             fg: '#fde68a', bg: '#1F1908', border: '#a16207' },
    expired:            { label: t('inspector.obnovlenie'),            fg: '#fde68a', bg: '#1F1908', border: '#a16207' },
  }), [t, i18n.language]);

  const load = useCallback(async () => {
    if (authLoading) return;
    if (!isAuthenticated) { setLoading(false); setError('not_authenticated'); return; }
    if (!isProvider)      { setLoading(false); setError('not_provider'); return; }
    try {
      const { data: json } = await api.get<VerifResponse>('/inspector/verification');
      setData(json);
      setError(null);
    } catch (e: any) {
      const msg = e?.response?.data?.message || e?.message || t('inspector.set');
      Alert.alert(t('inspector.ne_udalos_zagruzit'), msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [authLoading, isAuthenticated, isProvider, t]);

  useEffect(() => { load(); }, [load]);

  // Auto-hide the toast after 3.5s so it doesn't linger forever.
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(id);
  }, [toast]);

  const onRefresh = useCallback(() => { setRefreshing(true); load(); }, [load]);

  const pickDocument = useCallback(async (): Promise<ImagePicker.ImagePickerAsset | null> => {
    // Web doesn't need the gallery permission check (browser picker handles it).
    if (Platform.OS !== 'web') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(t('inspector.dostup_k_foto'),
          t('inspector.bez_dostupa_k_galeree_ne_poluchitsya_zagruzit_doku'));
        return null;
      }
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
      base64: Platform.OS === 'web',  // web returns base64 directly; native uses FileSystem
    });
    if (result.canceled || !result.assets?.[0]) return null;
    return result.assets[0];
  }, [t]);

  const handleUpload = async (kind: string) => {
    if (!isAuthenticated || !isProvider) return;
    const asset = await pickDocument();
    if (!asset) return;

    setUploadingKind(kind);
    try {
      // On web, ImagePicker already gives us base64 (data URI). On native,
      // we read the file from the URI using FileSystem.
      let b64: string;
      if (Platform.OS === 'web' && asset.base64) {
        b64 = asset.base64;
      } else if (Platform.OS === 'web' && asset.uri?.startsWith('data:')) {
        b64 = asset.uri.split(',')[1] || '';
      } else {
        b64 = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      }
      const fileName = asset.fileName || `${kind}_${Date.now()}.jpg`;
      const mimeType = asset.mimeType || 'image/jpeg';

      await api.post('/inspector/verification/upload', {
        kind, fileName, mimeType, dataBase64: b64,
      });
      setToast({ kind: 'success', text: t('inspector.dokument_otpravlen') });
      await load();
    } catch (e: any) {
      const msg = e?.response?.data?.message || e?.message || t('inspector.oshibka_otpravki');
      setToast({ kind: 'error', text: msg });
    } finally {
      setUploadingKind(null);
    }
  };

  const handleBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)' as any);
  }, [router]);

  if (loading || authLoading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}><ActivityIndicator color="#FFB020" /></View>
      </SafeAreaView>
    );
  }

  if (error === 'not_authenticated' || error === 'not_provider') {
    const isAuthErr = error === 'not_authenticated';
    return (
      <SafeAreaView style={styles.safe} edges={['top']} testID="inspector-verification-guard">
        <View style={styles.header}>
          <TouchableOpacity onPress={handleBack} testID="verification-back" hitSlop={12}>
            <Ionicons name="chevron-back" size={24} color="#FFF" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('inspector.verifikaciya')}</Text>
          <View style={{ width: 24 }} />
        </View>
        <View style={[styles.center, { paddingHorizontal: 24 }]}>
          <Ionicons name={isAuthErr ? 'lock-closed-outline' : 'shield-outline'} size={42} color="#FFB020" />
          <Text style={[styles.summaryHeadline, { textAlign: 'center', marginTop: 16 }]}>
            {isAuthErr ? t('inspector.nuzhno_vojti_v_akkaunt') : t('inspector.verifikaciya_tolko_dlya_inspektorov')}
          </Text>
          <Text style={[styles.reviewNoteText, { textAlign: 'center', marginTop: 8 }]}>
            {isAuthErr
              ? t('inspector.vojdite_chtoby_prodolzhit_verifikaciyu_dokumentov')
              : t('inspector.etot_razdel_dostupen_tolko_provajderam_i_inspektor')}
          </Text>
          <TouchableOpacity
            style={[styles.uploadBtn, { marginTop: 24, paddingHorizontal: 24 }]}
            onPress={() => isAuthErr ? router.push('/login' as any) : router.replace('/(tabs)' as any)}
            testID={isAuthErr ? 'verification-go-login' : 'verification-go-home'}
          >
            <Text style={styles.uploadBtnText}>
              {isAuthErr ? t('inspector.vojti') : t('inspector.na_glavnuyu')}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const total = data?.totalRequired ?? 4;
  const approved = data?.approvedCount ?? 0;
  const pending = data?.pendingCount ?? 0;

  const headline =
    data?.overallStatus === 'verified' ? t('inspector.verifikaciya_podtverzhdena')
    : data?.overallStatus === 'partial' ? t('inspector.dokumentaciya_prodolzhaet_formirovatsya')
    : t('inspector.dokumentaciya_formiruetsya');

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="inspector-verification">
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBack} testID="verification-back" hitSlop={12}>
          <Ionicons name="chevron-back" size={24} color="#FFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('inspector.verifikaciya')}</Text>
        <View style={{ width: 24 }} />
      </View>

      {toast ? (
        <View
          style={[
            styles.toast,
            toast.kind === 'success' ? styles.toastSuccess : styles.toastError,
          ]}
          testID={`verification-toast-${toast.kind}`}
        >
          <Ionicons
            name={toast.kind === 'success' ? 'checkmark-circle' : 'alert-circle'}
            size={16}
            color={toast.kind === 'success' ? '#bbf7d0' : '#fde68a'}
          />
          <Text
            style={[
              styles.toastText,
              { color: toast.kind === 'success' ? '#bbf7d0' : '#fde68a' },
            ]}
            numberOfLines={2}
          >
            {toast.text}
          </Text>
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FFB020" />}
      >
        <View style={styles.summary} testID="verification-summary">
          <Text style={styles.summaryLabel}>{t('inspector.status')}</Text>
          <Text style={styles.summaryHeadline}>{headline}</Text>
          <View style={styles.progressRow}>
            <Text style={styles.progressText}>
              {t('inspector.progress_x_of_y', {
                defaultValue: '{{approved}} of {{total}} confirmed',
                approved, total,
              })}
            </Text>
            {pending > 0 ? (
              <View style={styles.pendingPill}>
                <Text style={styles.pendingPillText}>
                  {t('inspector.x_on_review', { defaultValue: '{{n}} on review', n: pending })}
                </Text>
              </View>
            ) : null}
          </View>
          <View style={styles.progressTrack}>
            <View
              style={[styles.progressFill, { width: `${(approved / Math.max(total, 1)) * 100}%` }]}
            />
          </View>
        </View>

        {data?.rejectedCount ? (
          <View style={styles.reviewNote} testID="verification-rejection-banner">
            <Text style={styles.reviewNoteText}>
              {t('inspector.po_chasti_dokumentov_zaproshen_dopolnitelnyj_obzor', {
                defaultValue: 'По части документов запрошен дополнительный обзор. Обновлённую документацию можно отправить.',
              })}
            </Text>
          </View>
        ) : null}

        {data?.documents.map((doc) => (
          <DocCard
            key={doc.kind}
            doc={doc}
            label={KIND_LABEL[doc.kind] || doc.kind}
            hint={KIND_HINT[doc.kind]}
            tone={STATUS_TONE[doc.status] || STATUS_TONE.missing}
            reasonLabel={doc.rejectionReason ? t(REASON_KEY[doc.rejectionReason] || REASON_KEY.other) : null}
            busy={uploadingKind === doc.kind}
            onUpload={() => handleUpload(doc.kind)}
            t={t}
          />
        ))}

        <View style={{ height: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function DocCard({ doc, label, hint, tone, reasonLabel, busy, onUpload, t }: {
  doc: VerifDoc;
  label: string;
  hint: string;
  tone: { label: string; fg: string; bg: string; border: string };
  reasonLabel: string | null;
  busy: boolean;
  onUpload: () => void;
  t: (k: string, o?: any) => string;
}) {
  const canUpload = doc.status === 'missing' || doc.status === 'rejected'
    || doc.status === 'needs_resubmission' || doc.status === 'expired';
  const isApproved = doc.status === 'approved';

  return (
    <View style={[styles.card, { borderColor: tone.border }]} testID={`verification-card-${doc.kind}`}>
      {/* Title row — full-width, never gets squeezed by the badge. */}
      <View style={styles.cardTitleRow}>
        <View style={[styles.iconBubble, isApproved && styles.iconBubbleApproved]}>
          <Ionicons
            name={isApproved ? 'checkmark' : 'document-text-outline'}
            size={18}
            color={isApproved ? '#bbf7d0' : '#FFB020'}
          />
        </View>
        <Text style={styles.cardTitle} numberOfLines={2}>{label}</Text>
      </View>

      {hint ? <Text style={styles.cardHint}>{hint}</Text> : null}

      {/* Status badge — its own row, can wrap freely. */}
      <View style={[styles.statusBadge, { backgroundColor: tone.bg, borderColor: tone.border }]}>
        <Text style={[styles.statusBadgeText, { color: tone.fg }]} numberOfLines={2}>
          {tone.label}
        </Text>
      </View>

      {doc.fileName && doc.uploadedAt ? (
        <View style={styles.fileMetaRow}>
          <Ionicons name="document-attach-outline" size={14} color="#71717A" />
          <Text style={styles.fileMetaText} numberOfLines={1}>
            {doc.fileName} · {new Date(doc.uploadedAt).toLocaleDateString()}
          </Text>
        </View>
      ) : null}

      {doc.status === 'rejected' && (reasonLabel || doc.rejectionNote) ? (
        <View style={styles.rejectBlock} testID={`verification-reject-${doc.kind}`}>
          <Text style={styles.rejectHeader}>{t('inspector.zametka_obzora')}</Text>
          {reasonLabel ? <Text style={styles.rejectReason}>{reasonLabel}</Text> : null}
          {doc.rejectionNote ? <Text style={styles.rejectNote}>{doc.rejectionNote}</Text> : null}
        </View>
      ) : null}

      {canUpload ? (
        <TouchableOpacity
          style={[styles.uploadBtn, busy && { opacity: 0.6 }]}
          onPress={onUpload}
          disabled={busy}
          testID={`verification-upload-${doc.kind}`}
        >
          {busy ? (
            <ActivityIndicator size="small" color="#000" />
          ) : (
            <>
              <Ionicons name="cloud-upload-outline" size={16} color="#000" />
              <Text style={styles.uploadBtnText}>
                {doc.status === 'missing'
                  ? t('inspector.dobavit_dokument')
                  : t('inspector.obnovit_dokument')}
              </Text>
            </>
          )}
        </TouchableOpacity>
      ) : null}

      {doc.status === 'pending_review' || doc.status === 'uploaded' ? (
        <View style={styles.pendingHint}>
          <Ionicons name="time-outline" size={12} color="#fde68a" />
          <Text style={styles.pendingHintText}>{t('inspector.ozhidaet_proverki_2')}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0A' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: '#1f1f22',
  },
  headerTitle: { color: '#FFF', fontSize: 13, fontWeight: '900', letterSpacing: 1.5 },
  content: { padding: 16 },

  toast: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginHorizontal: 16, marginTop: 12,
    paddingHorizontal: 12, paddingVertical: 10,
    borderRadius: 10, borderWidth: 1,
  },
  toastSuccess: { backgroundColor: '#0a1a0c', borderColor: '#14532d' },
  toastError:   { backgroundColor: '#1F1908', borderColor: '#a16207' },
  toastText:    { flex: 1, fontSize: 13, fontWeight: '600' },

  summary: {
    padding: 16, borderRadius: 12, backgroundColor: '#141414',
    borderWidth: 1, borderColor: '#27272a', marginBottom: 16,
  },
  summaryLabel: { color: '#71717A', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  summaryHeadline: { color: '#FFF', fontSize: 17, fontWeight: '800', marginTop: 4 },
  progressRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginTop: 12, gap: 8,
  },
  progressText: { color: '#A1A1AA', fontSize: 12, fontWeight: '600' },
  pendingPill: {
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6,
    backgroundColor: '#1F1908', borderWidth: 1, borderColor: '#a16207',
  },
  pendingPillText: { color: '#fde68a', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  progressTrack: {
    height: 6, marginTop: 8, borderRadius: 3,
    backgroundColor: '#1f1f22', overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: '#FFB020', borderRadius: 3 },

  reviewNote: {
    padding: 12, marginBottom: 16,
    backgroundColor: '#141414', borderWidth: 1, borderColor: '#27272a', borderRadius: 10,
  },
  reviewNoteText: { color: '#D4D4D8', fontSize: 12, lineHeight: 18 },

  card: {
    backgroundColor: '#141414', padding: 14, borderRadius: 12,
    borderWidth: 1, marginBottom: 12,
  },
  cardTitleRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  iconBubble: {
    width: 32, height: 32, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#1F1908', borderWidth: 1, borderColor: '#a16207',
  },
  iconBubbleApproved: { backgroundColor: '#0a1a0c', borderColor: '#14532d' },
  cardTitle: { flex: 1, color: '#FFF', fontSize: 16, fontWeight: '800' },
  cardHint: { color: '#A1A1AA', fontSize: 12, marginTop: 8, lineHeight: 17 },

  statusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: 6, borderWidth: 1, marginTop: 12, maxWidth: '100%',
  },
  statusBadgeText: { fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },

  fileMetaRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10,
  },
  fileMetaText: { color: '#71717A', fontSize: 11, flex: 1 },

  rejectBlock: {
    marginTop: 12, padding: 10, borderRadius: 8,
    backgroundColor: '#1F1908', borderWidth: 1, borderColor: '#a16207',
  },
  rejectHeader: { color: '#fde68a', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  rejectReason: { color: '#fde68a', fontSize: 13, fontWeight: '700', marginTop: 4 },
  rejectNote: { color: '#fde68a', fontSize: 12, marginTop: 4, lineHeight: 17 },

  uploadBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 11, marginTop: 12, borderRadius: 8, backgroundColor: '#FFB020',
  },
  uploadBtnText: { color: '#000', fontSize: 13, fontWeight: '900', letterSpacing: 0.5 },

  pendingHint: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginTop: 10, paddingHorizontal: 4,
  },
  pendingHintText: { color: '#fde68a', fontSize: 11, fontWeight: '700' },
});
