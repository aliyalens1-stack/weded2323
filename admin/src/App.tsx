import { useEffect, lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './stores/authStore';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';

// ──────────────────────────────────────────────────────────────────────
// Step B.1 — Bundle split: every protected admin page is lazy-loaded.
// Login + Layout stay eager (always rendered on first paint).
// Vite manualChunks (see vite.config.ts) groups these by domain so
// that Operations admins don't pay for Automation chunks they never open.
// ──────────────────────────────────────────────────────────────────────

// Operations
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const AutoRequestsPage = lazy(() => import('./pages/AutoRequestsPage'));
// Car-Selection-2 — advisory workflow admin operations console
const CarSelectionPage = lazy(() => import('./pages/CarSelectionPage'));
const PaymentsAndCreditsPage = lazy(() => import('./pages/PaymentsAndCreditsPage'));
// Sprint Customer-Notify-2.5 — narrative preview surface
const CustomerNotifyPreviewPage = lazy(() => import('./pages/CustomerNotifyPreviewPage'));
// Sprint Customer-Notify-3A Phase A — delivery lifecycle observability
const CustomerNotifyLifecyclePage = lazy(() => import('./pages/CustomerNotifyLifecyclePage'));
// Service Marketplace v1 — единая биржа заявок (admin UI для управления)
const ServiceMarketplaceExchange = lazy(() => import('./pages/ServiceMarketplaceExchange'));
// Sprint 2 — Geo Matching admin heatmap
const ServiceMarketplaceMap = lazy(() => import('./pages/ServiceMarketplaceMap'));
const LiveMonitorPage = lazy(() => import('./pages/LiveMonitorPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const OrganizationsPage = lazy(() => import('./pages/OrganizationsPage'));
const ProvidersPage = lazy(() => import('./pages/ProvidersPage'));
const ProviderDetailPage = lazy(() => import('./pages/ProviderDetailPage'));
const ServicesPage = lazy(() => import('./pages/ServicesPage'));
const MapPage = lazy(() => import('./pages/MapPage'));
const BookingsPage = lazy(() => import('./pages/BookingsPage'));
const QuotesPage = lazy(() => import('./pages/QuotesPage'));
const PaymentsPage = lazy(() => import('./pages/PaymentsPage'));
const DisputesPage = lazy(() => import('./pages/DisputesPage'));
const ReviewsPage = lazy(() => import('./pages/ReviewsPage'));
const ProviderInboxPage = lazy(() => import('./pages/ProviderInboxPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const AdminInboxPage = lazy(() => import('./pages/AdminInboxPage'));
const AdminReputationPage = lazy(() => import('./pages/AdminReputationPage'));
const AdminAssignmentsPage = lazy(() => import('./pages/AdminAssignmentsPage'));
const AdminOpsMapPage = lazy(() => import('./pages/AdminOpsMapPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AuditLogPage = lazy(() => import('./pages/AuditLogPage'));
const InspectionForensicsPage = lazy(() => import('./pages/InspectionForensicsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const FeatureFlagsPage = lazy(() => import('./pages/FeatureFlagsPage'));
const SuggestionsPage = lazy(() => import('./pages/SuggestionsPage'));
const SystemHealthPage = lazy(() => import('./pages/SystemHealthPage'));
const SystemErrorsPage = lazy(() => import('./pages/SystemErrorsPage'));
const ProviderLifecyclePage = lazy(() => import('./pages/ProviderLifecyclePage'));
const OperatorPerformancePage = lazy(() => import('./pages/OperatorPerformancePage'));

// Governance
const GeoOpsPage = lazy(() => import('./pages/GeoOpsPage'));
const MarketControlPage = lazy(() => import('./pages/MarketControlPage'));
const ReputationPage = lazy(() => import('./pages/ReputationPage'));
const SupplyQualityPage = lazy(() => import('./pages/SupplyQualityPage'));
const ZoneControlPage = lazy(() => import('./pages/ZoneControlPage'));
const EconomyControlPage = lazy(() => import('./pages/EconomyControlPage'));
const DistributionControlPage = lazy(() => import('./pages/DistributionControlPage'));
// Sprint 3 Step 1 — Verification Admin Queue
const VerificationQueuePage = lazy(() => import('./pages/VerificationQueuePage'));
const IncidentControlPage = lazy(() => import('./pages/IncidentControlPage'));
const DemandControlPage = lazy(() => import('./pages/DemandControlPage'));
const DemandActionsPage = lazy(() => import('./pages/DemandActionsPage'));
const GovernanceScorePage = lazy(() => import('./pages/GovernanceScorePage'));
const ProviderBehaviorPage = lazy(() => import('./pages/ProviderBehaviorPage'));
const RequestFlowPage = lazy(() => import('./pages/RequestFlowPage'));

// Automation
const AutomationDashboardPage = lazy(() => import('./pages/AutomationDashboardPage'));
const AutomationControlPage = lazy(() => import('./pages/AutomationControlPage'));
const AutoActionsPage = lazy(() => import('./pages/AutoActionsPage'));
const ActionChainsPage = lazy(() => import('./pages/ActionChainsPage'));
const ExecutionMonitorPage = lazy(() => import('./pages/ExecutionMonitorPage'));
const ExecutionReplayPage = lazy(() => import('./pages/ExecutionReplayPage'));
const ShadowModePage = lazy(() => import('./pages/ShadowModePage'));
const IdempotencyPage = lazy(() => import('./pages/IdempotencyPage'));
const ROITrackingPage = lazy(() => import('./pages/ROITrackingPage'));
const UnifiedStatePage = lazy(() => import('./pages/UnifiedStatePage'));
const FailsafePage = lazy(() => import('./pages/FailsafePage'));
const FeedbackLoopPage = lazy(() => import('./pages/FeedbackLoopPage'));
const DryRunPage = lazy(() => import('./pages/DryRunPage'));
const AutoRulePerformancePage = lazy(() => import('./pages/AutoRulePerformancePage'));

// Forecast / Simulation / Rules
const SimulationPage = lazy(() => import('./pages/SimulationPage'));
const RuleVisualizerPage = lazy(() => import('./pages/RuleVisualizerPage'));
const PlaybooksPage = lazy(() => import('./pages/PlaybooksPage'));
const ForecastDashboardPage = lazy(() => import('./pages/ForecastDashboardPage'));

// Revenue / Billing
const RevenueExperimentsPage = lazy(() => import('./pages/RevenueExperimentsPage'));
const MonetizationPage = lazy(() => import('./pages/MonetizationPage'));
const StripePaymentsPage = lazy(() => import('./pages/StripePaymentsPage'));
const StripeSettingsPage = lazy(() => import('./pages/StripeSettingsPage'));
const SupportChatPage = lazy(() => import('./pages/SupportChatPage'));
const RevenueDashboardPage = lazy(() => import('./pages/RevenueDashboardPage'));

// Phase 4 Sprint A — Real-Production layer
const IntegrationsPage = lazy(() => import('./pages/IntegrationsPage'));
const WorkersPage = lazy(() => import('./pages/WorkersPage'));

// Wave 2 — Marketplace Supervision (operator visibility layer)
const BidAuditPage = lazy(() => import('./pages/marketplace-supervision/BidAuditPage'));
const AutoBidAuditPage = lazy(() => import('./pages/marketplace-supervision/AutoBidAuditPage'));
const BoostAuditPage = lazy(() => import('./pages/marketplace-supervision/BoostAuditPage'));
const WithdrawalAuditPage = lazy(() => import('./pages/marketplace-supervision/WithdrawalAuditPage'));
const ZoneOperationsPage = lazy(() => import('./pages/marketplace-supervision/ZoneOperationsPage'));

// Wave 3 — Provider Operations Center
const OperationsCenterPage = lazy(() => import('./pages/provider-operations/OperationsCenterPage'));
const ProviderTopologyPage = lazy(() => import('./pages/provider-operations/TopologyPage'));


function PageFallback() {
  return (
    <div
      data-testid="admin-page-loading"
      className="min-h-[60vh] flex items-center justify-center"
    >
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
    </div>
  );
}


function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading, token } = useAuthStore();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

export default function App() {
  const { checkAuth } = useAuthStore();

  useEffect(() => {
    checkAuth();
  }, []);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route
          element={
            <Suspense fallback={<PageFallback />}>
              {/* react-router v6: rendering an Outlet under Suspense ensures
                  the spinner is visible while the lazy chunk is loading.
                  Outlet is implicit when this <Route> has children. */}
              <RouteOutlet />
            </Suspense>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="auto-requests" element={<AutoRequestsPage />} />
          <Route path="service-marketplace" element={<ServiceMarketplaceExchange />} />
          <Route path="service-marketplace/map" element={<ServiceMarketplaceMap />} />
          <Route path="car-selection" element={<CarSelectionPage />} />
          <Route path="auto-payments" element={<PaymentsAndCreditsPage />} />
          <Route path="live-monitor" element={<LiveMonitorPage />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="organizations" element={<OrganizationsPage />} />
          <Route path="providers" element={<ProvidersPage />} />
          <Route path="providers/:id" element={<ProviderDetailPage />} />
          <Route path="services" element={<ServicesPage />} />
          <Route path="map" element={<MapPage />} />
          <Route path="geo-ops" element={<GeoOpsPage />} />
          <Route path="market-control" element={<MarketControlPage />} />
          <Route path="bookings" element={<BookingsPage />} />
          <Route path="quotes" element={<QuotesPage />} />
          <Route path="payments" element={<PaymentsPage />} />
          <Route path="disputes" element={<DisputesPage />} />
          <Route path="reviews" element={<ReviewsPage />} />
          <Route path="provider-inbox" element={<ProviderInboxPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="customer-notify" element={<CustomerNotifyPreviewPage />} />
          <Route path="customer-notify/lifecycle" element={<CustomerNotifyLifecyclePage />} />
          <Route path="inbox" element={<AdminInboxPage />} />
          <Route path="reputation" element={<AdminReputationPage />} />
          <Route path="assignments" element={<AdminAssignmentsPage />} />
          <Route path="ops-map" element={<AdminOpsMapPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="audit-log" element={<AuditLogPage />} />
          <Route path="inspection-forensics" element={<InspectionForensicsPage />} />
          <Route path="feature-flags" element={<FeatureFlagsPage />} />
          <Route path="suggestions" element={<SuggestionsPage />} />
          <Route path="providers/:providerId/reputation" element={<ReputationPage />} />
          <Route path="supply-quality" element={<SupplyQualityPage />} />
          <Route path="verification-queue" element={<VerificationQueuePage />} />
          <Route path="zone-control" element={<ZoneControlPage />} />
          <Route path="economy" element={<EconomyControlPage />} />
          <Route path="distribution-control" element={<DistributionControlPage />} />
          <Route path="incidents" element={<IncidentControlPage />} />
          <Route path="demand-control" element={<DemandControlPage />} />
          <Route path="demand-actions" element={<DemandActionsPage />} />
          <Route path="governance-score" element={<GovernanceScorePage />} />
          <Route path="revenue-experiments" element={<RevenueExperimentsPage />} />
          <Route path="provider-behavior" element={<ProviderBehaviorPage />} />
          <Route path="request-flow" element={<RequestFlowPage />} />
          <Route path="system-health" element={<SystemHealthPage />} />
          <Route path="system/errors" element={<SystemErrorsPage />} />
          <Route path="providers/lifecycle" element={<ProviderLifecyclePage />} />
          <Route path="operators" element={<OperatorPerformancePage />} />
          <Route path="simulation" element={<SimulationPage />} />
          <Route path="rules/visualizer" element={<RuleVisualizerPage />} />
          <Route path="playbooks" element={<PlaybooksPage />} />
          <Route path="automation/dashboard" element={<AutomationDashboardPage />} />
          <Route path="automation/control" element={<AutomationControlPage />} />
          <Route path="automation/auto-actions" element={<AutoActionsPage />} />
          <Route path="automation/chains" element={<ActionChainsPage />} />
          <Route path="automation/engine" element={<ExecutionMonitorPage />} />
          <Route path="automation/replay" element={<ExecutionReplayPage />} />
          <Route path="automation/shadow" element={<ShadowModePage />} />
          <Route path="automation/idempotency" element={<IdempotencyPage />} />
          <Route path="automation/roi" element={<ROITrackingPage />} />
          <Route path="automation/unified-state" element={<UnifiedStatePage />} />
          <Route path="automation/failsafe" element={<FailsafePage />} />
          <Route path="automation/feedback" element={<FeedbackLoopPage />} />
          <Route path="automation/dry-run" element={<DryRunPage />} />
          <Route path="automation/performance" element={<AutoRulePerformancePage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="monetization" element={<MonetizationPage />} />
          <Route path="billing/stripe" element={<StripePaymentsPage />} />
          <Route path="billing/stripe-settings" element={<StripeSettingsPage />} />
          <Route path="integrations" element={<IntegrationsPage />} />
          <Route path="workers" element={<WorkersPage />} />
          <Route path="billing/support-chat" element={<SupportChatPage />} />
          <Route path="revenue" element={<RevenueDashboardPage />} />
          <Route path="forecast" element={<ForecastDashboardPage />} />

          {/* Wave 2 — Marketplace Supervision */}
          <Route path="supervision/bids" element={<BidAuditPage />} />
          <Route path="supervision/auto-bids" element={<AutoBidAuditPage />} />
          <Route path="supervision/boosts" element={<BoostAuditPage />} />
          <Route path="supervision/withdrawals" element={<WithdrawalAuditPage />} />
          <Route path="supervision/zones" element={<ZoneOperationsPage />} />

          {/* Wave 3 — Provider Operations Center */}
          <Route path="provider-operations" element={<OperationsCenterPage />} />
          <Route path="provider-operations/topology" element={<ProviderTopologyPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

// Tiny shim — react-router v6 implicit Outlet for the Suspense wrapper above.
import { Outlet } from 'react-router-dom';
function RouteOutlet() {
  return <Outlet />;
}
