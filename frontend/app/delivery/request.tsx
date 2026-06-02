/**
 * Delivery cluster — Пригон / Импорт.
 *
 * EU import is its own concierge service (NOT a public-marketplace bid auction).
 * We route eu_import / door_to_door to /auto-import/create, and keep the old
 * cluster form only for the lighter sub-services (car_pickup, customs_help).
 */
import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import ClusterRequestForm from '../../src/components/ClusterRequestForm';

export default function DeliveryRequestScreen() {
  const params = useLocalSearchParams<{ service?: string }>();
  const service = String(params?.service || 'eu_import');

  // Concierge flow — full multi-step form + lifecycle tracker.
  if (service === 'eu_import' || service === 'door_to_door') {
    return <Redirect href={'/auto-import/create' as any} />;
  }

  // Lighter sub-services keep the legacy marketplace path.
  return (
    <ClusterRequestForm
      cluster="delivery"
      defaultServiceKey={service as any}
    />
  );
}
