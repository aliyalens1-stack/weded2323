/**
 * Provider Workbench — single work-item card.
 *
 * Owns its own `useTranslation()`/`useRouter()` — no implicit closures over
 * page-level hooks. This is the canonical fix for the "t is not defined"
 * runtime error: every sub-component MUST declare the hooks it consumes.
 */
import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { tokens } from '../../theme/tokens';
import { getContactLabels, getStateGroups, stateColors } from './constants';
import { formatCountdown, formatRelative, formatScheduledLabel } from './utils';
import type { ProviderWorkItem } from './types';
import type { WorkbenchStyles } from './styles';

const C = tokens.colors;

export interface WorkItemCardProps {
  item: ProviderWorkItem;
  busy: boolean;
  onPrimary: () => void;
  onReject: () => void;
  /**
   * Theme-aware styles built once by the parent screen — passed down so the
   * card never has to call `makeStyles` itself (single rasterisation per
   * theme change).
   */
  styles: WorkbenchStyles;
  isDark: boolean;
}

export function WorkItemCard({ item, busy, onPrimary, onReject, styles, isDark }: WorkItemCardProps) {
  const router = useRouter();
  const { t } = useTranslation();

  const overdueLabel = t('provider.prosrocheno');
  const countdown = formatCountdown(item.expectedActionBy, t);
  const overdue = countdown === overdueLabel;
  const isOffer = item.state === 'needs_response';

  // Status header colour follows the same semantic mapping as state dots.
  const statusColor = stateColors(isDark)[item.state];
  const statusLabel = getStateGroups(t).find((g) => g.state === item.state)?.label ?? item.state;

  const scheduledLabel = formatScheduledLabel(item.scheduledFor);
  const kindIcon = item.kind === 'inspection' ? 'search' : 'construct';
  const surgeActive = (item.priceShown.surge ?? 1) > 1;
  const contactLabels = getContactLabels(t);

  return (
    <View
      style={[styles.card, overdue && styles.cardOverdue]}
      testID={`mobile-workitem-${item.id}`}
    >
      {/* ── BLOCK 1: STATUS HEADER ── */}
      <View style={[styles.statusStrip, { backgroundColor: statusColor }]} />
      <View style={styles.statusHeader}>
        <View style={styles.statusHeaderLeft}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <Text style={styles.statusHeaderLabel} numberOfLines={1}>
            {statusLabel.toUpperCase()}
          </Text>
        </View>
        <View style={styles.kindPill}>
          <Ionicons name={kindIcon} size={11} color={C.brandDark} style={{ marginRight: 4 }} />
          <Text style={styles.kindPillText}>
            {item.kind === 'inspection' ? t('provider.osmotr') : t('provider.servis')}
          </Text>
        </View>
      </View>

      {/* ── BLOCK 2: SERVICE TITLE ── */}
      <View style={styles.titleBlock}>
        <Text style={styles.cardTitle} numberOfLines={2}>{item.serviceLabel}</Text>
        <Text style={styles.cardTimeAgo}>{formatRelative(item.enteredCurrentStateAt, t)}</Text>
      </View>

      <View style={styles.divider} />

      {/* ── BLOCK 3: CUSTOMER / LOCATION / SCHEDULE ── */}
      <View style={styles.infoBlock}>
        <View style={styles.infoRow}>
          <Ionicons
            name="person-outline"
            size={14}
            color={isDark ? C.subtextDark : C.subtextLight}
            style={styles.infoIcon}
          />
          <Text style={styles.infoText} numberOfLines={1}>{item.customer.name}</Text>
        </View>
        {(item.customer.address || item.customer.distanceKm != null) && (
          <View style={styles.infoRow}>
            <Ionicons
              name="location-outline"
              size={14}
              color={isDark ? C.subtextDark : C.subtextLight}
              style={styles.infoIcon}
            />
            <Text style={styles.infoText} numberOfLines={1}>
              {item.customer.address || '—'}
              {item.customer.distanceKm != null ? `  ·  ${item.customer.distanceKm.toFixed(1)} km` : ''}
            </Text>
          </View>
        )}
        {scheduledLabel && (
          <View style={styles.infoRow}>
            <Ionicons
              name="calendar-outline"
              size={14}
              color={isDark ? C.subtextDark : C.subtextLight}
              style={styles.infoIcon}
            />
            <Text style={styles.infoText} numberOfLines={1}>{scheduledLabel}</Text>
          </View>
        )}
      </View>

      <View style={styles.divider} />

      {/* ── BLOCK 4: PRICE + SLA COUNTDOWN ── */}
      <View style={styles.priceBlock}>
        <View style={styles.priceLeft}>
          <Text style={styles.priceAmount}>
            {item.priceShown.amount} <Text style={styles.priceCurrency}>{item.priceShown.currency}</Text>
          </Text>
          {surgeActive && (
            <View style={styles.surgeBadge}>
              <Ionicons name="trending-up" size={10} color={C.warning} />
              <Text style={styles.surgeBadgeText}>×{item.priceShown.surge!.toFixed(2)}</Text>
            </View>
          )}
        </View>
        {countdown && (
          <View style={[styles.countdownPill, overdue && styles.countdownPillOverdue]}>
            <Ionicons
              name={overdue ? 'warning' : 'time-outline'}
              size={12}
              color={overdue ? C.error : C.warning}
            />
            <Text style={[styles.countdownText, overdue && { color: C.error }]}>
              {overdue ? t('provider.prosrocheno_2') : countdown}
            </Text>
          </View>
        )}
      </View>

      {/* ── BLOCK 5 (optional): BLOCKED REASON ── */}
      {item.blockedReason && (
        <View style={styles.blockedBox} testID={`mobile-workitem-blocked-${item.id}`}>
          <View style={styles.blockedHeader}>
            <Ionicons name="alert-circle" size={14} color={C.error} />
            <Text style={styles.blockedTitle}>{t('provider.chto_meshaet')}</Text>
          </View>
          <Text style={styles.blockedMessage}>{item.blockedReason.message}</Text>
          <Pressable
            style={styles.blockedBtn}
            testID={`mobile-workitem-contact-${item.blockedReason.contactWho}-${item.id}`}
            onPress={() => {
              const who = item.blockedReason!.contactWho;
              const issue = item.blockedReason!.message;
              const ref = `${item.kind === 'inspection' ? 'Inspection' : 'Booking'} ${item.id} (${item.serviceLabel})`;
              const subject = who === 'customer'
                ? t('provider.soobschenie_klientu_po_ref', { ref })
                : t('provider.zablokirovano_ref', { ref });
              const messageBody = t('provider.chto_meshaet_issue_n_nzayavka_ref_nklient_item_cus', {
                issue,
                ref,
                customer: item.customer.name,
              });
              const category = who === 'customer' ? 'general' : who === 'admin' ? 'admin' : 'general';
              router.push({
                pathname: '/support',
                params: { subject, message: messageBody, category },
              } as any);
            }}
          >
            <Ionicons
              name={item.blockedReason.contactWho === 'customer' ? 'call-outline' : 'chatbubble-outline'}
              size={14}
              color={C.error}
              style={{ marginRight: 6 }}
            />
            <Text style={styles.blockedBtnText}>
              {contactLabels[item.blockedReason.contactWho]}
            </Text>
          </Pressable>
        </View>
      )}

      {item.primaryAction && (
        <View style={styles.actions}>
          {/* Primary action: «Принять» for offers (green) / amber for everything else. */}
          <Pressable
            disabled={busy}
            onPress={onPrimary}
            testID={`mobile-workitem-action-${item.primaryAction.verb}-${item.id}`}
            style={({ pressed }) => [
              styles.btn,
              isOffer ? styles.btnAccept : styles.btnBrand,
              busy && { opacity: 0.6 },
              pressed && !busy && { transform: [{ scale: 0.98 }], opacity: 0.92 },
            ]}
          >
            <Text style={isOffer ? styles.btnAcceptText : styles.btnBrandText}>
              {busy ? t('provider.vypolnyaem') : item.primaryAction.label}
            </Text>
          </Pressable>

          {/* Reject lives next to Accept ONLY on offer cards.
              At rest: neutral outline (no permanent red).
              On press: turns red — explicit, intentional, no ambiguity. */}
          {isOffer && (
            <Pressable
              disabled={busy}
              onPress={onReject}
              testID={`mobile-workitem-action-reject-${item.id}`}
              style={({ pressed }) => [
                styles.btn,
                pressed && !busy ? styles.btnRejectPressed : styles.btnReject,
              ]}
            >
              {({ pressed }) => (
                <Text
                  style={pressed && !busy ? styles.btnRejectPressedText : styles.btnRejectText}
                >
                {t('provider.otklonit', 'Отклонить')}
                </Text>
              )}
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

export default WorkItemCard;
