/**
 * Inspector Analytics — operator intelligence surface (Phase 3).
 *
 * Surfaces 5 deterministic workflow funnel metrics + behavioural patterns
 * for the calling inspector over the last 30 days. The surface is strictly
 * operational tooling — there is intentionally NO rating, leaderboard,
 * XP, gamification, or social comparison. The inspector reads the numbers
 * and decides if their behaviour matches their intent.
 *
 * Data source: GET /api/inspector/analytics/me — single endpoint, server
 * computes everything from the canonical event streams.
 */
import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Text from '../../src/components/ui/Text';
import { useThemeContext } from '../../src/context/ThemeContext';
import { api } from '../../src/services/api';

type Funnel = {
  requestsReceived: number;
  opened: number;
  startedBids: number;
  submittedBids: number;
  completedJobs: number;
};

type Pattern = {
  code: string;
  label: string;
  detail: string;
};

type AnalyticsResp = {
  windowDays: number;
  funnel: Funnel;
  patterns: Pattern[];
  totals: {
    jobsCompleted: number;
    jobsInProgress: number;
    reportsSubmitted30d: number;
    reportsApproved30d: number;
    reportsRejected30d: number;
  };
  avgDurationSec: number | null;
  avgScore: number | null;
  criticalRate: number | null;
  warningRate: number | null;
};

const FUNNEL_STEPS: Array<{ key: keyof Funnel; label: string; meaning: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { key: 'requestsReceived', label: 'Requests received', meaning: 'workload',       icon: 'mail-outline' },
  { key: 'opened',           label: 'Opened',            meaning: 'responsiveness', icon: 'eye-outline' },
  { key: 'startedBids',      label: 'Started bids',      meaning: 'engagement',     icon: 'create-outline' },
  { key: 'submittedBids',    label: 'Submitted bids',    meaning: 'conversion',     icon: 'send-outline' },
  { key: 'completedJobs',    label: 'Completed jobs',    meaning: 'productivity',   icon: 'checkmark-done-outline' },
];

function fmtDuration(sec: number | null): string {
  if (sec == null) return '—';
  if (sec < 60) return `${Math.round(sec)}s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export default function InspectorAnalyticsScreen() {
  const { colors } = useThemeContext();
  const router = useRouter();
  const [data, setData] = useState<AnalyticsResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.get<AnalyticsResp>('/inspector/analytics/me');
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.message || e?.message || 'Failed to load');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load();
  }, [load]);

  const styles = makeStyles(colors);

  if (loading) {
    return (
      <SafeAreaView style={styles.screen} testID="inspector-analytics-loading">
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']} testID="inspector-analytics-screen">
      <Stack.Screen options={{ title: 'My Analytics', headerShown: false }} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          testID="analytics-back-btn"
        >
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text variant="h2" style={styles.title}>My Analytics</Text>
          <Text variant="caption" tone="muted" style={styles.subtitle}>
            Last {data?.windowDays ?? 30} days · operational view, not a score
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        showsVerticalScrollIndicator={false}
      >
        {error && (
          <View style={[styles.errorBox, { borderColor: '#dc2626', backgroundColor: '#fee2e2' }]} testID="analytics-error">
            <Text style={{ color: '#7f1d1d' }}>{error}</Text>
          </View>
        )}

        {/* Funnel */}
        <Text variant="h3" style={styles.sectionTitle}>Workflow funnel</Text>
        <View style={styles.funnelList} testID="analytics-funnel">
          {FUNNEL_STEPS.map((step) => {
            const value = data?.funnel?.[step.key] ?? 0;
            return (
              <View
                key={step.key}
                style={[styles.funnelRow, { backgroundColor: colors.card, borderColor: colors.border }]}
                testID={`funnel-row-${step.key}`}
              >
                <View style={[styles.funnelIcon, { backgroundColor: colors.background }]}>
                  <Ionicons name={step.icon} size={18} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.funnelLabel}>{step.label}</Text>
                  <Text variant="caption" tone="muted">{step.meaning}</Text>
                </View>
                <Text style={styles.funnelValue} testID={`funnel-value-${step.key}`}>
                  {value}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Patterns */}
        <Text variant="h3" style={styles.sectionTitle}>Patterns</Text>
        {data?.patterns?.length ? (
          <View style={styles.patternList} testID="analytics-patterns">
            {data.patterns.map((p) => (
              <View
                key={p.code}
                style={[styles.patternRow, { backgroundColor: colors.card, borderColor: colors.border }]}
                testID={`pattern-${p.code}`}
              >
                <Ionicons name="information-circle-outline" size={20} color={colors.primary} style={{ marginTop: 1 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.patternLabel}>{p.label}</Text>
                  <Text variant="caption" tone="muted">{p.detail}</Text>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View style={[styles.emptyBox, { backgroundColor: colors.card, borderColor: colors.border }]} testID="analytics-patterns-empty">
            <Text tone="muted">No behavioural observations in this window.</Text>
          </View>
        )}

        {/* Quality (kept compact — supports the patterns above) */}
        <Text variant="h3" style={styles.sectionTitle}>Report quality</Text>
        <View style={styles.qualityGrid} testID="analytics-quality">
          <QualityCell
            label="Submitted"
            value={String(data?.totals?.reportsSubmitted30d ?? 0)}
            colors={colors}
            testID="quality-submitted"
          />
          <QualityCell
            label="Approved"
            value={String(data?.totals?.reportsApproved30d ?? 0)}
            colors={colors}
            testID="quality-approved"
          />
          <QualityCell
            label="Rejected"
            value={String(data?.totals?.reportsRejected30d ?? 0)}
            colors={colors}
            testID="quality-rejected"
          />
          <QualityCell
            label="Avg duration"
            value={fmtDuration(data?.avgDurationSec ?? null)}
            colors={colors}
            testID="quality-duration"
          />
        </View>

        <View style={{ height: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function QualityCell({
  label,
  value,
  colors,
  testID,
}: {
  label: string;
  value: string;
  colors: any;
  testID?: string;
}) {
  return (
    <View
      style={[
        styles.qualityCell,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
      testID={testID}
    >
      <Text variant="caption" tone="muted">{label}</Text>
      <Text style={[styles.qualityValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  qualityCell: {
    flex: 1,
    minWidth: '45%',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  qualityValue: {
    fontSize: 18,
    fontWeight: '700',
    marginTop: 2,
  },
});

function makeStyles(colors: any) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 16,
      gap: 8,
    },
    backBtn: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      color: colors.text,
    },
    subtitle: {
      marginTop: 2,
    },
    scrollContent: {
      paddingHorizontal: 16,
      paddingBottom: 24,
    },
    sectionTitle: {
      color: colors.text,
      marginTop: 16,
      marginBottom: 8,
    },
    funnelList: {
      gap: 8,
    },
    funnelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 12,
      borderWidth: 1,
      borderRadius: 12,
      gap: 12,
    },
    funnelIcon: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    funnelLabel: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '600',
    },
    funnelValue: {
      color: colors.text,
      fontSize: 22,
      fontWeight: '700',
      minWidth: 40,
      textAlign: 'right',
    },
    patternList: {
      gap: 8,
    },
    patternRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      padding: 12,
      borderWidth: 1,
      borderRadius: 12,
      gap: 10,
    },
    patternLabel: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
      marginBottom: 2,
    },
    emptyBox: {
      padding: 14,
      borderWidth: 1,
      borderRadius: 12,
    },
    errorBox: {
      padding: 12,
      borderWidth: 1,
      borderRadius: 10,
      marginBottom: 12,
    },
    qualityGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
  });
}
