'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
import { useChatBrandScopeStore } from '@/stores/use-chat-brand-scope-store';
import { cn } from '@/lib/utils';

/**
 * Which chats Chat's lists show: the open brand's and the ones about the
 * workspace as a whole (a Help question), or every brand's with All brands
 * on. The query string GET /api/chat/conversations takes for it, and the
 * brand it is about.
 */
export function useChatBrandScope() {
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  const allBrands = useChatBrandScopeStore((s) => s.allBrands);
  const setAllBrands = useChatBrandScopeStore((s) => s.setAllBrands);
  const scoped = !allBrands && brand !== null;
  const params = new URLSearchParams();
  if (scoped) {
    params.set('brandId', brand.id);
    params.set('workspace', '1');
  }
  return { brand, allBrands, setAllBrands, scoped, query: params.toString() };
}

/** "All brands" / "Only {brand}": switches the lists between the two. */
export function ChatBrandScopeToggle({ className }: { className?: string }) {
  const t = useTranslations('chatShell.brandScope');
  const { brand, allBrands, setAllBrands } = useChatBrandScope();
  if (!brand) return null;
  return (
    <button
      type="button"
      data-action="chat.brandScope"
      aria-pressed={allBrands}
      title={allBrands ? t('onlyHint', { brand: brand.name }) : t('allHint', { brand: brand.name })}
      onClick={() => setAllBrands(!allBrands)}
      className={cn(
        'max-w-[60%] truncate normal-case tracking-normal underline-offset-2 hover:text-foreground hover:underline',
        className,
      )}
    >
      {allBrands ? t('only', { brand: brand.name }) : t('all')}
    </button>
  );
}

/**
 * Over an open chat about another brand than the one picked: says which, and
 * offers a new chat for this one, so its answers don't mix the two.
 */
export function OtherBrandChatNote({
  chatBrandId,
  onNewChat,
}: {
  chatBrandId: string | null | undefined;
  /** The side panel's New chat; the Chat page links to a new chat. */
  onNewChat?: () => void;
}) {
  const t = useTranslations('chatShell.brandScope');
  const brands = useBrandStore((s) => s.brands);
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  if (!chatBrandId || !activeBrandId || chatBrandId === activeBrandId) return null;
  const about = brands.find((b) => b.id === chatBrandId);
  const active = brands.find((b) => b.id === activeBrandId);
  if (!about || !active) return null;
  const action = t('newFor', { brand: active.name });
  return (
    <p
      data-slot="other-brand-chat"
      className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
    >
      <span>{t('about', { brand: about.name })}</span>
      {onNewChat ? (
        <button
          type="button"
          data-action="chat.newForBrand"
          onClick={onNewChat}
          className="font-medium underline underline-offset-2"
        >
          {action}
        </button>
      ) : (
        <Link
          href="/dashboard/chat"
          data-action="chat.newForBrand"
          className="font-medium underline underline-offset-2"
        >
          {action}
        </Link>
      )}
    </p>
  );
}
