'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useServerErrorText } from '@/hooks/use-server-error';
import { setPortfolioDetails } from '@/lib/actions/portfolio';
import { CLIENT_GROUP_MAX, NONE, type PortfolioBrand } from '@/lib/portfolio';

export interface PortfolioPerson {
  id: string;
  name: string;
}

/**
 * A brand's client group and owner (00600), for an Admin or a Manager. The
 * client group is free text with the groups already in use offered; the
 * owner is one of the workspace's members, or no one.
 */
export function PortfolioDetailsDialog({
  brand,
  groups,
  people,
  onClose,
  onSaved,
}: {
  brand: PortfolioBrand | null;
  groups: string[];
  people: PortfolioPerson[];
  onClose: () => void;
  onSaved: (
    brandId: string,
    details: { clientGroup: string | null; ownerId: string | null },
  ) => void;
}) {
  const t = useTranslations('brands.portfolio.details');
  const serverError = useServerErrorText();
  const listId = useId();
  const [clientGroup, setClientGroup] = useState('');
  const [owner, setOwner] = useState<string>(NONE);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!brand) return;
    setClientGroup(brand.clientGroup ?? '');
    setOwner(brand.ownerId ?? NONE);
  }, [brand]);

  const ownerItems = [
    { value: NONE, label: t('noOwner') },
    ...people.map((person) => ({ value: person.id, label: person.name })),
  ];

  const save = async () => {
    if (!brand) return;
    setSaving(true);
    try {
      const saved = await setPortfolioDetails(brand.id, {
        clientGroup: clientGroup.trim() || null,
        ownerId: owner === NONE ? null : owner,
      });
      if (!saved.ok) {
        toast.error(t(saved.failure === 'notAllowed' ? 'notAllowed' : 'invalid'));
        return;
      }
      onSaved(brand.id, { clientGroup: saved.clientGroup, ownerId: saved.ownerId });
      toast.success(t('saved'));
      onClose();
    } catch (err) {
      toast.error(serverError(err, t('failed')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={brand !== null} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('title', { name: brand?.name ?? '' })}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="block space-y-1.5 text-sm font-medium">
            <span>{t('client')}</span>
            <Input
              value={clientGroup}
              maxLength={CLIENT_GROUP_MAX}
              list={listId}
              placeholder={t('clientPlaceholder')}
              data-action="portfolio.details.client"
              onChange={(event) => setClientGroup(event.target.value)}
              disabled={saving}
            />
            <datalist id={listId}>
              {groups.map((group) => (
                <option key={group} value={group} />
              ))}
            </datalist>
          </label>
          <div className="space-y-1.5">
            <span id={`${listId}-owner`} className="block text-sm font-medium">
              {t('owner')}
            </span>
            <Select
              items={ownerItems}
              value={owner}
              onValueChange={(value: string | null) => value && setOwner(value)}
              disabled={saving}
            >
              <SelectTrigger className="w-full" aria-labelledby={`${listId}-owner`}>
                <SelectValue className="truncate" />
              </SelectTrigger>
              <SelectContent>
                {ownerItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              {t('cancel')}
            </Button>
            <Button type="submit" data-action="portfolio.details.save" disabled={saving}>
              {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
