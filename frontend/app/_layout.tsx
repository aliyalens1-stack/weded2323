import React, { useEffect } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useTranslation } from 'react-i18next';
import { AuthProvider } from '../src/context/AuthContext';
import { ToastProvider } from '../src/context/ToastContext';
import { ThemeProvider, useThemeContext } from '../src/context/ThemeContext';
import { LocationProvider } from '../src/context/LocationContext';
import { CityProvider, useCity } from '../src/context/CityContext';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useIconFonts } from '../src/hooks/use-icon-fonts';
// init i18next (sets up resources, language, persistence)
import '../src/i18n';
import { theme } from '../src/context/ThemeContext';
const colors = theme.colors;

// Keep the native splash visible from cold start until icon fonts register.
// Required because @expo/vector-icons' componentDidMount fallback fires
// Font.loadAsync against a broken vendor path if any <Icon> mounts before
// the family is registered — which throws on Android Expo Go.
SplashScreen.preventAutoHideAsync().catch(() => {});

function LoadingScreen() {
  const { colors } = useThemeContext();
  const { t } = useTranslation();
  return (
    <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
        {t('app.loading')}
      </Text>
    </View>
  );
}

/**
 * Stage 2 — Onboarding gate.
 * If city has never been selected → redirect to /city-select before showing the app.
 * Skipped on welcome (/) and city-select itself to avoid loops.
 */
function CityOnboardingGate({ children }: { children: React.ReactNode }) {
  const { loading, hasSelected } = useCity();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (hasSelected) return;
    const path = '/' + segments.join('/');
    // Allow welcome, login, register, city-select, forgot-password, invite,
    // and the auto-request choose screen (Phase 3.0a — pre-form scenario picker)
    // without forcing city pick. The form itself collects city.
    const passThrough = [
      '/', '/login', '/register', '/city-select', '/forgot-password', '/invite',
      // Auth V2 — email verification + role selection on the post-register path.
      '/verify-email', '/role-select',
      '/auto-request/choose', '/auto-request/create',
      // Phase 3.0b P0-1 — payment funnel reachable for guests without city onboarding
      '/payment-success', '/payment-cancelled',
      // P1.5 — free risk preview reachable from link paste before city pick
      '/inspection-preview',
      // Phase C.3 — Provider Workspace + Customer Comparison reachable for guests
      '/provider/workspace',
      // Phase 3.1 — Provider Mobile Parity (Workbench + Earnings Clarity).
      // Both screens have their own auth-rehydration gate; city-select pre-redirect
      // would block the provider operational/money perception surfaces.
      '/provider/workbench',
      '/provider/earnings-clarity',
      // 2026-05-17 — Earnings tab (the wallet/Доходы centre tab) routes here.
      // It owns its own role+auth gate (see provider-intelligence.tsx). The
      // city-onboarding redirect would lock the inspector out of money-truth.
      '/provider-intelligence',
      '/dashboard/requests',
      // Step 4 — Customer Request Creation V1 + Pass C continuity bridge.
      // The intake surface collects its own location substrate; the
      // establishment / continuity / cognition surfaces are restrained
      // read models that must not be gated by the city onboarding flow.
      '/customer/request',
      '/customer/inspection',
      // UX-4B — customer-facing inspection report viewer must be reachable
      // via deep link (e.g. from email / share sheet) before city onboarding.
      '/inspection-report',
      // Partner self-registration owns its own city selector (3. Where you
      // operate). Forcing city onboarding before partner-register would
      // double-pick city and lose deep-link entry from marketing pages.
      '/partner-register',
      // Admin partner-verification queue (approve/reject). Admins log in
      // from any device — city onboarding is a customer concept.
      '/admin/partner-verifications',
      '/admin/coverage',
      // Sprint 5 — Trust & Retention surfaces. Trust profile + post-escrow
      // review + pending list must be reachable via deep-link from
      // notifications and marketplace cards without re-asking city.
      '/trust',
      '/review',
      // Sprint 6 — Disputes. Open/detail screens must be reachable via
      // deep-link from notifications and request detail without re-asking city.
      '/disputes',
      // Sprint 7 — Stripe Connect onboarding (provider payouts).
      '/provider/stripe-connect',
      // Sprint 8 — Provider Urgent Match deep-link from push notification.
      '/provider/urgent-match',
      // 2026-05-25 — Inspector cabinet (jobs board, job detail, exposures,
      // verification, public profile). Inspectors operate across cities;
      // their jobs carry their own `city` field. Gating the cabinet on
      // user-level city onboarding blocked the entire inspector flow
      // (user reported "can't open report / can't see history / nothing
      // changed" — root cause was this gate, not the inspector logic).
      '/inspector',
    ];
    if (passThrough.some((p) => path === p || path.startsWith(p + '/'))) return;
    router.replace('/city-select?redirect=/(tabs)' as any);
  }, [loading, hasSelected, segments, router]);

  return <>{children}</>;
}

function RootLayoutNav() {
  const { colors, isDark } = useThemeContext();
  const [iconsLoaded, iconsError] = useIconFonts();

  useEffect(() => {
    if (iconsLoaded || iconsError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [iconsLoaded, iconsError]);

  if (!iconsLoaded && !iconsError) return null;

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <CityOnboardingGate>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            animation: 'slide_from_right',
          }}
        />
      </CityOnboardingGate>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <LocationProvider>
            <CityProvider>
              <ToastProvider>
                <RootLayoutNav />
              </ToastProvider>
            </CityProvider>
          </LocationProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  loadingText: {
    fontSize: 16,
    fontWeight: '500',
  },
});
