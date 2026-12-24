import { ShopifyClaimCard } from '@/components/settings/shopify-claim-card';

/**
 * Connect a Shopify store installed from Shopify (#1266): the claim link the
 * API sends the merchant to after they approved the app there. Signing in
 * or up first comes back here (`next`).
 */
export default function ShopifyConnectPage() {
  return (
    <div className="mx-auto w-full max-w-xl p-4 sm:p-6">
      <ShopifyClaimCard />
    </div>
  );
}
