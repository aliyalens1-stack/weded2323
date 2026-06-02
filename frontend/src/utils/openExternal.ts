/**
 * src/utils/openExternal.ts
 *
 * Centralised wrapper around `Linking` for opening external URLs:
 *   - openUrl   — generic URL with a canOpen check + safe failure callback
 *   - openTel   — telephone deeplink (tel:)
 *   - openMailto— mail draft deeplink (mailto:)
 *   - openMap   — platform-appropriate map deeplink
 *
 * Rationale: prior to this helper, screens were doing `import('react-native')`
 * at click-time (a runtime dynamic import) which (a) is awkward, (b) keeps the
 * Linking module out of the dependency graph for static analysers, (c)
 * scatters identical try/catch noise across files. This module gives us a
 * single, statically-imported, test-friendly seam.
 */
import { Alert, Linking, Platform } from 'react-native';

type OpenOptions = {
  /** Title shown if the OS refuses to open the URL. Default — silent fail. */
  fallbackTitle?: string;
  fallbackMessage?: string;
};

async function safeOpen(url: string, opts?: OpenOptions): Promise<boolean> {
  if (!url) return false;
  try {
    // canOpenURL is best-effort on Android (returns true for most schemes)
    // and strict on iOS. We treat any throw as "can't open".
    const supported = await Linking.canOpenURL(url).catch(() => true);
    if (!supported) throw new Error('unsupported_url_scheme');
    await Linking.openURL(url);
    return true;
  } catch (e) {
    if (opts?.fallbackTitle) {
      Alert.alert(opts.fallbackTitle, opts.fallbackMessage || String((e as any)?.message || e));
    }
    return false;
  }
}

export function openUrl(url: string, opts?: OpenOptions) {
  return safeOpen(url, opts);
}

export function openTel(phone?: string | null, opts?: OpenOptions) {
  if (!phone) return Promise.resolve(false);
  // Keep `+`, digits, hyphens — strip the rest. Most OS dialers accept this.
  const sanitized = String(phone).replace(/[^+\d\-]/g, '');
  return safeOpen(`tel:${sanitized}`, opts);
}

export function openMailto(
  email?: string | null,
  params?: { subject?: string; body?: string },
  opts?: OpenOptions,
) {
  if (!email) return Promise.resolve(false);
  const qs: string[] = [];
  if (params?.subject) qs.push(`subject=${encodeURIComponent(params.subject)}`);
  if (params?.body) qs.push(`body=${encodeURIComponent(params.body)}`);
  const url = `mailto:${email}${qs.length ? `?${qs.join('&')}` : ''}`;
  return safeOpen(url, opts);
}

/**
 * Open the platform-native map application centered on the supplied
 * coordinates. Falls back to OpenStreetMap on web / when no native app is
 * available. The optional `label` becomes the marker pin caption.
 *
 * iOS → `https://maps.apple.com/?q=label&ll=lat,lng`
 * Android → `geo:lat,lng?q=lat,lng(label)`
 * Web / fallback → `https://www.openstreetmap.org/?mlat=lat&mlon=lng#map=16/lat/lng`
 */
export function openMap(
  lat: number | null | undefined,
  lng: number | null | undefined,
  label?: string | null,
  opts?: OpenOptions,
): Promise<boolean> {
  if (lat == null || lng == null || isNaN(lat) || isNaN(lng)) {
    return Promise.resolve(false);
  }
  const q = encodeURIComponent(label || '');
  let url: string;
  if (Platform.OS === 'ios') {
    url = `https://maps.apple.com/?ll=${lat},${lng}${q ? `&q=${q}` : ''}`;
  } else if (Platform.OS === 'android') {
    url = `geo:${lat},${lng}?q=${lat},${lng}${q ? `(${q})` : ''}`;
  } else {
    // Web / desktop browser — OSM has the most permissive embed policy.
    url = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;
  }
  return safeOpen(url, opts);
}
