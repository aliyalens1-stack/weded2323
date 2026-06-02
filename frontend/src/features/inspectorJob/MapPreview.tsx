/**
 * src/features/inspectorJob/MapPreview.tsx
 *
 * Lightweight, dependency-free map preview for the inspector's job detail
 * screen.
 *
 * Why not react-native-maps?
 *   - It pulls native modules (Google Play services on Android, Apple
 *     MapKit on iOS) and a hefty bundle on web. For a "show one pin, then
 *     hand off to platform maps" feature it's massive over-kill.
 *
 * Approach:
 *   - Render a single OpenStreetMap raster tile (256x256) centered on the
 *     coordinate. OSM tile URLs are public and require no API key for
 *     low-traffic personal/demo usage (their tile policy explicitly allows
 *     this scale).
 *   - Overlay a pin icon at the visual center.
 *   - The whole card is pressable → `openMap(...)` deeplinks to the
 *     platform's native map app (Apple Maps / Google Maps / OSM web).
 *   - Below the tile: the human-readable address.
 *
 * Caveat: a SINGLE tile pins the requested coord exactly at the center of
 * the tile only when the coord happens to be at the center of the tile.
 * For most coords the pin is slightly offset — we compute the per-pixel
 * offset and translate the pin accordingly so the marker always points at
 * the real coordinate, not the tile center.
 */
import React, { useMemo } from 'react';
import { View, Text, Image, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { openMap } from '../../utils/openExternal';

const TILE_SIZE = 256;
const ZOOM = 15;

function lonToTileX(lon: number, zoom: number) {
  return ((lon + 180) / 360) * 2 ** zoom;
}
function latToTileY(lat: number, zoom: number) {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** zoom;
}

export interface MapPreviewProps {
  lat: number;
  lng: number;
  /** Address shown under the tile + as the platform-map marker label. */
  address?: string | null;
  /** Optional CTA label. Defaults to "Открыть в картах". */
  ctaLabel?: string;
  /** testID for automation. */
  testID?: string;
}

function MapPreviewInner({ lat, lng, address, ctaLabel, testID }: MapPreviewProps) {
  const { tileUrl, dx, dy } = useMemo(() => {
    const fx = lonToTileX(lng, ZOOM);
    const fy = latToTileY(lat, ZOOM);
    const xtile = Math.floor(fx);
    const ytile = Math.floor(fy);
    // Offset of the real coord from the center of the chosen tile, in px.
    const offsetX = (fx - xtile) * TILE_SIZE - TILE_SIZE / 2;
    const offsetY = (fy - ytile) * TILE_SIZE - TILE_SIZE / 2;
    return {
      tileUrl: `https://tile.openstreetmap.org/${ZOOM}/${xtile}/${ytile}.png`,
      dx: offsetX,
      dy: offsetY,
    };
  }, [lat, lng]);

  return (
    <Pressable
      style={styles.card}
      onPress={() => openMap(lat, lng, address, {
        fallbackTitle: 'Не удалось открыть карты',
        fallbackMessage: 'Проверьте, что на устройстве установлено картографическое приложение.',
      })}
      testID={testID || 'map-preview'}
    >
      <View style={styles.tileWrap}>
        <Image
          source={{ uri: tileUrl }}
          style={styles.tile}
          accessibilityLabel="OpenStreetMap tile"
        />
        {/* Pin — translated so it points at the actual coord, not tile centre. */}
        <View style={[styles.pinAnchor, { transform: [{ translateX: dx }, { translateY: dy - 14 }] }]}>
          <View style={styles.pin}>
            <Ionicons name="location" size={26} color="#EF4444" />
          </View>
        </View>
        {/* Top-right CTA pill. */}
        <View style={styles.cta}>
          <Ionicons name="open-outline" size={11} color="#0B0B0F" />
          <Text style={styles.ctaText}>{ctaLabel || 'Открыть в картах'}</Text>
        </View>
      </View>
      {address ? (
        <View style={styles.addrRow}>
          <Ionicons name="location-outline" size={14} color="#A1A1AA" />
          <Text style={styles.addrText} numberOfLines={2}>{address}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export default React.memo(MapPreviewInner);

const styles = StyleSheet.create({
  card: {
    marginTop: 12,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#2E2E2E',
    backgroundColor: '#0d0d0d',
  },
  tileWrap: {
    width: '100%',
    height: 160,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1A1A1F',
    position: 'relative',
    overflow: 'hidden',
  },
  tile: {
    position: 'absolute',
    width: TILE_SIZE * 1.4,
    height: TILE_SIZE * 1.4,
    opacity: 0.95,
  },
  pinAnchor: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 0,
    height: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  pin: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cta: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 14,
    backgroundColor: '#FFB020',
  },
  ctaText: { fontSize: 11, fontWeight: '800', color: '#0B0B0F' },
  addrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  addrText: { flex: 1, fontSize: 12, color: '#D1D5DB', fontWeight: '500' },
});
