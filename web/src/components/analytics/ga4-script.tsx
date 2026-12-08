import Script from 'next/script';
import { ga4InitScript, ga4MeasurementId } from '@/lib/ga4/config';

/**
 * Google Analytics 4 on every page of the cloud app, as on www (lib/ga4/config.ts).
 * Nothing at all without NEXT_PUBLIC_GA4_MEASUREMENT_ID, or off the cloud.
 */
export function Ga4Script() {
  const id = ga4MeasurementId();
  if (!id) return null;
  return (
    <>
      <Script id="ga4-init" strategy="afterInteractive">
        {ga4InitScript(id)}
      </Script>
      <Script
        id="ga4-gtag"
        strategy="afterInteractive"
        src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`}
      />
    </>
  );
}
