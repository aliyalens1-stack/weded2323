/**
 * Backward-compat redirect: /service-marketplace/public → /service-marketplace
 *
 * Старый экран публичной биржи переехал в корень `/service-marketplace`
 * (единый экран с табами «Все / Мои»). Этот файл оставлен на случай
 * deep-link'ов или старых пушей и просто делает silent replace.
 */
import { useEffect } from 'react';
import { useRouter } from 'expo-router';

export default function PublicMarketplaceRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/service-marketplace' as any);
  }, [router]);
  return null;
}
