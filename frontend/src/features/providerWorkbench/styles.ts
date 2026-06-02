/**
 * Provider Workbench — theme-aware StyleSheet factory.
 *
 * Doctrine (carry-over from /app/memory/theme_audit_2026_05_15.md):
 *   - There is NO module-level `styles` constant. Both the page and child
 *     components consume `useMemo(() => makeStyles(isDark), ...)` so a single
 *     ThemeContext change re-rasterises every surface.
 *   - Brand / success / warning / error / onBrand are theme-invariant — they
 *     encode intent, not surface, and stay identical in both palettes.
 */
import { StyleSheet } from 'react-native';
import { tokens } from '../../theme/tokens';

const C = tokens.colors;
const S = tokens.spacing;
const R = tokens.radius;

export function makeStyles(isDark: boolean) {
  const bg          = isDark ? C.bgDark         : C.bgLight;
  const card        = isDark ? C.cardDark       : C.cardLight;
  const text        = isDark ? C.textDark       : C.textLight;
  const subtext     = isDark ? C.subtextDark    : C.subtextLight;
  const border      = isDark ? C.borderDark     : C.borderLight;
  const brandSoft   = isDark ? C.brandSoftDark  : C.brandSoftLight;

  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: bg },

    header: {
      paddingHorizontal: S.md,
      paddingTop: S.xs,
      paddingBottom: S.md,
      backgroundColor: card,
      borderBottomWidth: 1,
      borderBottomColor: border,
    },
    headerTopRow: {
      height: 36,
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: S.xs,
    },
    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 4,
      paddingHorizontal: 4,
      marginLeft: -4,
      gap: 2,
    },
    backText: { fontSize: 15, fontWeight: '500', color: text },

    title: { fontSize: tokens.typography.h2, fontWeight: '700', color: text },
    subtitle: { fontSize: tokens.typography.caption, color: subtext, marginTop: 2 },

    personaBar: {
      marginTop: S.sm,
      paddingHorizontal: S.sm,
      paddingVertical: S.xs + 2,
      backgroundColor: brandSoft,
      borderRadius: R.sm,
      borderLeftWidth: 3,
      borderLeftColor: C.brand,
    },
    personaLabel: {
      fontSize: tokens.typography.micro,
      color: subtext,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      fontWeight: '600',
    },
    personaName: {
      fontSize: tokens.typography.body - 1,
      color: text,
      fontWeight: '700',
      marginTop: 2,
    },
    personaOrg: {
      fontSize: tokens.typography.caption - 1,
      color: subtext,
      marginTop: 2,
    },

    kpiRow: { flexDirection: 'row', gap: S.xs + 2, marginTop: S.sm + 2 },
    kpi: {
      flex: 1,
      backgroundColor: bg,
      borderRadius: R.sm,
      paddingVertical: S.sm,
      paddingHorizontal: S.xs + 2,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: border,
    },
    kpiNum: { fontSize: 22, fontWeight: '800', color: text },
    kpiLabel: { fontSize: tokens.typography.micro, color: subtext, marginTop: 2 },

    scroll: { padding: S.md, paddingBottom: S.xxl + 32 },
    center: { paddingVertical: S.xxl, alignItems: 'center', gap: S.sm },
    dim: { color: subtext, fontSize: tokens.typography.caption + 1 },

    group: { marginBottom: S.lg },
    groupHeader: { flexDirection: 'row', alignItems: 'center', gap: S.xs + 2 },
    dot: { width: 10, height: 10, borderRadius: 5 },
    groupTitle: { fontSize: tokens.typography.h3, fontWeight: '700', color: text, flex: 1 },
    groupCount: {
      backgroundColor: border,
      borderRadius: R.sm,
      paddingHorizontal: S.xs + 2,
      paddingVertical: 2,
      minWidth: 26,
      alignItems: 'center',
    },
    groupCountText: { fontSize: tokens.typography.caption, fontWeight: '700', color: subtext },
    groupHelper: {
      fontSize: tokens.typography.caption - 1,
      color: subtext,
      marginTop: 2,
      marginBottom: S.sm,
    },

    card: {
      backgroundColor: card,
      borderRadius: R.md,
      marginBottom: S.sm + 2,
      borderWidth: 1,
      borderColor: border,
      overflow: 'hidden',
      ...(isDark
        ? {}
        : { boxShadow: '0 1px 3px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)' as any }),
    },
    cardOverdue: { borderColor: C.error, borderWidth: 1.5 },

    statusStrip: { height: 3, width: '100%' },
    statusHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: S.md,
      paddingTop: S.sm + 2,
      paddingBottom: S.xs,
    },
    statusHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
      gap: 6,
    },
    statusDot: { width: 7, height: 7, borderRadius: 4 },
    statusHeaderLabel: {
      fontSize: tokens.typography.micro - 1,
      fontWeight: '800',
      color: subtext,
      letterSpacing: 0.8,
    },
    kindPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: brandSoft,
      borderRadius: R.sm - 2,
      paddingHorizontal: S.xs + 2,
      paddingVertical: 4,
    },
    kindPillText: {
      fontSize: tokens.typography.micro - 1,
      fontWeight: '800',
      color: C.brandDark,
      letterSpacing: 0.5,
      textTransform: 'uppercase',
    },

    titleBlock: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      paddingHorizontal: S.md,
      paddingTop: 2,
      paddingBottom: S.sm,
      gap: S.sm,
    },
    cardTitle: {
      fontSize: tokens.typography.body + 2,
      fontWeight: '700',
      color: text,
      flex: 1,
      lineHeight: 22,
    },
    cardTimeAgo: {
      fontSize: tokens.typography.micro,
      color: subtext,
      paddingTop: 2,
    },

    divider: {
      height: 1,
      backgroundColor: border,
      opacity: 0.6,
      marginHorizontal: S.md,
    },

    infoBlock: { paddingHorizontal: S.md, paddingVertical: S.sm, gap: 6 },
    infoRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    infoIcon: { width: 16, textAlign: 'center' },
    infoText: {
      flex: 1,
      fontSize: tokens.typography.caption + 1,
      color: text,
      fontWeight: '500',
    },

    priceBlock: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: S.md,
      paddingVertical: S.sm + 2,
    },
    priceLeft: { flexDirection: 'row', alignItems: 'center', gap: S.xs + 2 },
    priceAmount: {
      fontSize: 22,
      fontWeight: '800',
      color: text,
      letterSpacing: -0.5,
    },
    priceCurrency: {
      fontSize: tokens.typography.caption + 1,
      fontWeight: '600',
      color: subtext,
      letterSpacing: 0,
    },
    surgeBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      backgroundColor: 'rgba(245, 158, 11, 0.12)',
      paddingHorizontal: 6,
      paddingVertical: 3,
      borderRadius: R.sm - 4,
    },
    surgeBadgeText: {
      fontSize: tokens.typography.micro,
      fontWeight: '800',
      color: C.warning,
    },
    countdownPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: 'rgba(245, 158, 11, 0.10)',
      paddingHorizontal: S.xs + 2,
      paddingVertical: 5,
      borderRadius: R.sm - 4,
    },
    countdownPillOverdue: { backgroundColor: 'rgba(239, 68, 68, 0.10)' },
    countdownText: {
      fontSize: tokens.typography.caption,
      fontWeight: '700',
      color: C.warning,
    },

    blockedBox: {
      backgroundColor: 'rgba(239,68,68,0.06)',
      borderTopWidth: 1,
      borderTopColor: 'rgba(239,68,68,0.20)',
      paddingHorizontal: S.md,
      paddingVertical: S.sm,
    },
    blockedHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 4,
    },
    blockedTitle: {
      fontSize: tokens.typography.micro,
      fontWeight: '800',
      color: C.error,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    blockedMessage: {
      fontSize: tokens.typography.caption + 1,
      color: text,
      marginBottom: S.xs + 2,
      lineHeight: 18,
    },
    blockedBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      borderColor: C.error,
      borderWidth: 1,
      borderRadius: R.sm - 4,
      paddingVertical: 7,
      paddingHorizontal: S.sm,
      alignSelf: 'flex-start',
      backgroundColor: card,
    },
    blockedBtnText: { fontSize: tokens.typography.caption, color: C.error, fontWeight: '700' },

    actions: {
      flexDirection: 'row',
      gap: S.xs + 2,
      paddingHorizontal: S.md,
      paddingTop: S.xs + 2,
      paddingBottom: S.md - 2,
      borderTopWidth: 1,
      borderTopColor: border,
      backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : 'rgba(15,23,42,0.02)',
    },
    btn: {
      flex: 1,
      borderRadius: R.sm,
      paddingVertical: S.sm + 2,
      paddingHorizontal: S.sm + 2,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 48,
    },

    btnAccept: { backgroundColor: C.success },
    btnAcceptText: { color: '#FFFFFF', fontWeight: '700', fontSize: tokens.typography.body },

    btnBrand: { backgroundColor: C.brand },
    btnBrandText: { color: C.onBrand, fontWeight: '800', fontSize: tokens.typography.body },

    btnReject: { backgroundColor: card, borderWidth: 1, borderColor: border },
    btnRejectText: { color: subtext, fontWeight: '700', fontSize: tokens.typography.body },
    btnRejectPressed: {
      backgroundColor: 'rgba(239,68,68,0.08)',
      borderWidth: 1,
      borderColor: C.error,
    },
    btnRejectPressedText: {
      color: C.error,
      fontWeight: '700',
      fontSize: tokens.typography.body,
    },

    btnNeutral: { backgroundColor: card, borderWidth: 1, borderColor: border },
    btnNeutralText: { color: subtext, fontWeight: '700', fontSize: tokens.typography.body },

    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15,23,42,0.45)',
      justifyContent: 'center',
      padding: S.lg,
    },
    modal: { backgroundColor: card, borderRadius: R.md, padding: S.lg },
    modalTitle: {
      fontSize: tokens.typography.h3,
      fontWeight: '700',
      marginBottom: S.sm + 2,
      color: text,
    },
    modalLabel: { fontSize: tokens.typography.body + 1, fontWeight: '700', color: text },
    modalService: {
      fontSize: tokens.typography.caption + 1,
      color: subtext,
      marginTop: 4,
      marginBottom: S.md,
    },
    modalActions: { flexDirection: 'row', gap: S.xs + 2 },
  });
}

export type WorkbenchStyles = ReturnType<typeof makeStyles>;
