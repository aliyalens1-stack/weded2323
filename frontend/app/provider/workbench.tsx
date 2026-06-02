/**
 * Mobile Provider Workbench — surface twin of web ProviderWorkbench.
 *
 * Doctrine carry-over (see /app/memory/PRD.md, Phase 1):
 *   "Provider Workbench is not a workflow engine. It is a provider-facing
 *    operational projection over existing truths."
 *
 * Provider Mobile Parity discipline:
 *   - SAME backend endpoint: GET /api/provider/work-items
 *                            POST /api/provider/work-items/{id}/action
 *   - SAME shared contract:  @platform/domain/contracts/provider-work-item
 *   - SAME state vocabulary, SAME verbs, SAME blocked-reason codes.
 *
 * Modularity discipline (2026-05-25 refactor):
 *   - The previous 1097-line monolith has been decomposed into the
 *     `src/features/providerWorkbench/` feature folder. This file now owns
 *     ONLY the screen-level concerns: routing, auth gate, data fetch,
 *     action dispatch, modal, and group composition.
 *   - Sub-pieces (cards, styles, constants, formatters) are imported from
 *     the feature barrel. Each sub-module is independently testable.
 *   - All i18n labels are reactive: every `t(...)` call resolves at render
 *     time via `useTranslation()`, never at module load.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api } from '../../src/services/api';
import { useAuth } from '../../src/context/AuthContext';
import { useThemeContext } from '../../src/context/ThemeContext';
import { tokens } from '../../src/theme/tokens';

import {
  WorkItemCard,
  makeStyles,
  getStateGroups,
  stateColors,
  KIND_LABEL,
} from '../../src/features/providerWorkbench';
import type {
  ProviderWorkItem,
  ProviderWorkItemActionVerb,
  ProviderWorkItemState,
  ViewerPersona,
  ConfirmState,
} from '../../src/features/providerWorkbench';

const C = tokens.colors;

export default function MobileProviderWorkbench() {
  const { t } = useTranslation();
  const router = useRouter();
  const { isLoading: authLoading, isAuthenticated } = useAuth();
  const { isDark } = useThemeContext();

  // Theme-aware styles + state-group/colour maps. All depend on `isDark` (or
  // `t`), so they re-memoise when either changes — guarantees full theme +
  // i18n reactivity without re-rendering unrelated nodes.
  const styles = useMemo(() => makeStyles(isDark), [isDark]);
  const STATE_COLOR = useMemo(() => stateColors(isDark), [isDark]);
  const STATE_GROUPS = useMemo(() => getStateGroups(t), [t]);

  const [items, setItems] = useState<ProviderWorkItem[]>([]);
  const [viewer, setViewer] = useState<ViewerPersona | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  // Re-render driver for live countdowns (1s tick). Stored as an opaque
  // counter — components don't read it directly, they just observe the
  // re-render side-effect.
  const [, setTick] = useState(0);
  const mountedRef = useRef(true);

  // Back navigation:
  //   - if router can go back, do that (preserve stack)
  //   - else fall back to Profile (the canonical entry point)
  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/profile');
    }
  }, [router]);

  const fetchItems = useCallback(async () => {
    try {
      const { data } = await api.get<{ items: ProviderWorkItem[]; viewer?: ViewerPersona }>(
        '/provider/work-items',
      );
      if (mountedRef.current) {
        setItems(data.items || []);
        setViewer(data.viewer || null);
        setError(null);
      }
    } catch (e: any) {
      if (mountedRef.current) {
        setError(e?.response?.data?.message || t('provider.ne_udalos_zagruzit_rabochij_stol'));
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [t]);

  useEffect(() => {
    mountedRef.current = true;
    if (authLoading) return;
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    fetchItems();
    const interval = setInterval(() => setTick((tk) => tk + 1), 1000);
    return () => {
      mountedRef.current = false;
      clearInterval(interval);
    };
  }, [authLoading, isAuthenticated, fetchItems]);

  const callAction = useCallback(
    async (item: ProviderWorkItem, verb: ProviderWorkItemActionVerb) => {
      // Inspection report submission is a dedicated screen, not an inline action.
      if (verb === 'submit_report' && item.kind === 'inspection') {
        const rawId = item.id.replace(/^ij_/, '');
        router.push(`/inspector/job/${rawId}/report` as any);
        return;
      }
      setBusyId(item.id);
      try {
        // Sprint: Provider Dispatch Hardening + Action Idempotency.
        // Same (item, verb, epoch-minute) ⇒ same key ⇒ backend short-circuits
        // duplicates within a 60-second window without re-firing side-effects.
        const idemKey = `wb_${item.id}_${verb}_${Math.floor(Date.now() / 60000)}`;
        const { data } = await api.post<{ item?: ProviderWorkItem; removed?: boolean; id?: string }>(
          `/provider/work-items/${encodeURIComponent(item.id)}/action`,
          { verb },
          { headers: { 'Idempotency-Key': idemKey } },
        );
        if (data.removed) {
          setItems((prev) => prev.filter((x) => x.id !== item.id));
        } else if (data.item) {
          setItems((prev) => {
            const idx = prev.findIndex((x) => x.id === item.id);
            if (idx === -1) return [data.item as ProviderWorkItem, ...prev];
            const next = prev.slice();
            next[idx] = data.item as ProviderWorkItem;
            return next;
          });
        }
      } catch (e: any) {
        Alert.alert(
          t('provider.dejstvie_ne_vypolneno'),
          e?.response?.data?.message || t('inspector.poprobujte_esche_raz'),
        );
      } finally {
        setBusyId(null);
      }
    },
    [router, t],
  );

  const handlePrimary = useCallback(
    (item: ProviderWorkItem) => {
      const action = item.primaryAction;
      if (!action) return;
      if (action.confirmationRequired) {
        setConfirm({
          itemId: item.id,
          verb: action.verb,
          label: action.label,
          serviceLabel: item.serviceLabel,
        });
        return;
      }
      callAction(item, action.verb);
    },
    [callAction],
  );

  const grouped = useMemo(() => {
    const m = new Map<ProviderWorkItemState, ProviderWorkItem[]>();
    for (const it of items) {
      const list = m.get(it.state) || [];
      list.push(it);
      m.set(it.state, list);
    }
    return m;
  }, [items]);

  const totals = useMemo(
    () => ({
      needsResponse: items.filter((i) => i.state === 'needs_response').length,
      inProgress: items.filter((i) =>
        ['in_progress', 'on_site', 'en_route'].includes(i.state),
      ).length,
      blocked: items.filter((i) => i.state === 'blocked').length,
    }),
    [items],
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header} testID="mobile-workbench-header">
        {/* Back affordance — primary discoverability for return flow. */}
        <View style={styles.headerTopRow}>
          <TouchableOpacity
            onPress={handleBack}
            hitSlop={12}
            activeOpacity={0.7}
            style={styles.backBtn}
            testID="mobile-workbench-back"
          >
            <Ionicons name="chevron-back" size={22} color={isDark ? C.textDark : C.textLight} />
            <Text style={styles.backText}>{t('inspector.nazad_2')}</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.title}>Workbench</Text>
        <Text style={styles.subtitle}>
          {t('provider.chto_ot_menya_sejchas_trebuetsya_i_pochemu')}
        </Text>

        {viewer && (
          <View style={styles.personaBar} testID="mobile-workbench-persona">
            <Text style={styles.personaLabel}>{t('provider.vy_rabotaete_kak')}</Text>
            <Text style={styles.personaName} numberOfLines={1}>
              {viewer.displayName}
              {viewer.kind ? ` · ${KIND_LABEL[viewer.kind] ?? viewer.kind}` : ''}
            </Text>
            {viewer.organizationName ? (
              <Text style={styles.personaOrg} numberOfLines={1}>
                {t('provider.ot_imeni', 'от имени')} · {viewer.organizationName}
              </Text>
            ) : null}
          </View>
        )}

        <View style={styles.kpiRow}>
          <View style={styles.kpi} testID="mobile-workbench-kpi-needs">
            <Text style={[styles.kpiNum, totals.needsResponse > 0 && { color: C.warning }]}>
              {totals.needsResponse}
            </Text>
            <Text style={styles.kpiLabel}>{t('provider.zhdut_otveta')}</Text>
          </View>
          <View style={styles.kpi} testID="mobile-workbench-kpi-progress">
            <Text style={[styles.kpiNum, totals.inProgress > 0 && { color: C.success }]}>
              {totals.inProgress}
            </Text>
            <Text style={styles.kpiLabel}>{t('provider.v_rabote')}</Text>
          </View>
          <View style={styles.kpi} testID="mobile-workbench-kpi-blocked">
            <Text style={[styles.kpiNum, totals.blocked > 0 && { color: C.error }]}>
              {totals.blocked}
            </Text>
            <Text style={styles.kpiLabel}>{t('provider.blok')}</Text>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchItems();
            }}
            tintColor={C.brand}
          />
        }
        testID="mobile-workbench"
      >
        {loading && (
          <View style={styles.center} testID="mobile-workbench-loading">
            <ActivityIndicator color={C.brand} />
            <Text style={styles.dim}>{t('provider.zagruzhaem_rabochij_stol')}</Text>
          </View>
        )}

        {error && !loading && (
          <View style={styles.center} testID="mobile-workbench-error">
            <Text style={[styles.dim, { color: C.error }]}>{error}</Text>
          </View>
        )}

        {!loading && !error && items.length === 0 && (
          <View style={styles.center} testID="mobile-workbench-empty">
            <Text style={styles.dim}>{t('provider.poka_net_aktivnyh_zakazov_i_predlozhenij')}</Text>
          </View>
        )}

        {STATE_GROUPS.map(({ state, label, helper }) => {
          const list = grouped.get(state) || [];
          if (list.length === 0) return null;
          return (
            <View key={state} style={styles.group} testID={`mobile-workbench-group-${state}`}>
              <View style={styles.groupHeader}>
                <View style={[styles.dot, { backgroundColor: STATE_COLOR[state] }]} />
                <Text style={styles.groupTitle}>{label}</Text>
                <View style={styles.groupCount}>
                  <Text style={styles.groupCountText}>{list.length}</Text>
                </View>
              </View>
              <Text style={styles.groupHelper}>{helper}</Text>
              {list.map((it) => (
                <WorkItemCard
                  key={it.id}
                  item={it}
                  busy={busyId === it.id}
                  onPrimary={() => handlePrimary(it)}
                  onReject={() => callAction(it, 'reject')}
                  styles={styles}
                  isDark={isDark}
                />
              ))}
            </View>
          );
        })}
      </ScrollView>

      <Modal
        visible={confirm !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirm(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modal} testID="mobile-workbench-confirm">
            <Text style={styles.modalTitle}>{t('provider.podtverdit_dejstvie')}</Text>
            <Text style={styles.modalLabel}>{confirm?.label}</Text>
            <Text style={styles.modalService}>{confirm?.serviceLabel}</Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.btn, styles.btnNeutral]}
                onPress={() => setConfirm(null)}
                testID="mobile-workbench-confirm-cancel"
              >
                <Text style={styles.btnNeutralText}>{t('inspector.otmena')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, styles.btnAccept]}
                onPress={() => {
                  const c = confirm;
                  setConfirm(null);
                  if (!c) return;
                  const item = items.find((x) => x.id === c.itemId);
                  if (item) callAction(item, c.verb);
                }}
                testID="mobile-workbench-confirm-ok"
              >
                <Text style={styles.btnAcceptText}>{t('provider.podtverdit')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
