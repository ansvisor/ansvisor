'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useRouter } from '@/i18n/navigation';
import { searchSentimentBrands, setBrandSentiment } from '@/lib/actions/staff-brand-sentiment';
import { MIN_BRAND_QUERY, type StaffSentimentBrand } from '@/lib/staff-brand-sentiment';

/**
 * Sentiment by brand, on the staff's Sentiment page (00622): a search for a
 * brand by name, in every workspace, and the brands whose sentiment is off,
 * each with Turn off or Turn on. Off, its answers are saved neutral with no
 * model call and the app hides sentiment for it. The page reads the list
 * again after a change.
 */
export function BrandSentiment({ offBrands }: { offBrands: StaffSentimentBrand[] }) {
  const t = useTranslations('staffSentiment.brands');
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<StaffSentimentBrand[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const searchable = query.trim().length >= MIN_BRAND_QUERY;

  const search = async (event: FormEvent) => {
    event.preventDefault();
    if (!searchable || searching) return;
    setSearching(true);
    setMessage(null);
    try {
      setResults(await searchSentimentBrands(query));
    } catch {
      setMessage({ text: t('failed'), failed: true });
    } finally {
      setSearching(false);
    }
  };

  const change = async (brand: StaffSentimentBrand, on: boolean) => {
    setBusy(brand.id);
    setMessage(null);
    try {
      const result = await setBrandSentiment(brand.id, on);
      if (!result.ok) {
        setMessage({ text: t('failed'), failed: true });
        return;
      }
      setMessage({ text: t(on ? 'turnedOn' : 'turnedOff', { brand: brand.name }), failed: false });
      setResults((prev) =>
        prev ? prev.map((b) => (b.id === brand.id ? { ...b, sentimentEnabled: on } : b)) : prev,
      );
      router.refresh();
    } catch {
      setMessage({ text: t('failed'), failed: true });
    } finally {
      setBusy(null);
    }
  };

  const table = (brands: StaffSentimentBrand[], label: string) => (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('brand')}</TableHead>
          <TableHead>{t('workspace')}</TableHead>
          <TableHead>{t('sentiment')}</TableHead>
          <TableHead className="text-end" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {brands.map((brand) => (
          <TableRow key={brand.id}>
            <TableCell className="font-medium">{brand.name}</TableCell>
            <TableCell className="text-muted-foreground">{brand.organizationName ?? '—'}</TableCell>
            <TableCell>
              <Badge variant={brand.sentimentEnabled ? 'secondary' : 'outline'}>
                {brand.sentimentEnabled ? t('on') : t('off')}
              </Badge>
            </TableCell>
            <TableCell className="text-end">
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => void change(brand, !brand.sentimentEnabled)}
              >
                {brand.sentimentEnabled ? t('turnOff') : t('turnOn')}
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );

  return (
    <Card data-testid="brand-sentiment">
      <CardHeader>
        <CardTitle className="text-base">{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">{t('description')}</p>
        <form onSubmit={search} className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="sentiment-brand-search">{t('searchLabel')}</Label>
            <Input
              id="sentiment-brand-search"
              value={query}
              placeholder={t('searchPlaceholder')}
              onChange={(event) => setQuery(event.target.value)}
              className="w-72"
            />
          </div>
          <Button type="submit" variant="outline" disabled={!searchable || searching}>
            {t('search')}
          </Button>
        </form>
        {message && (
          <p
            role={message.failed ? 'alert' : 'status'}
            className={message.failed ? 'text-destructive' : 'text-muted-foreground'}
          >
            {message.text}
          </p>
        )}
        {results &&
          (results.length === 0 ? (
            <p className="text-muted-foreground">{t('noResults')}</p>
          ) : (
            table(results, t('searchLabel'))
          ))}
        <div className="space-y-1.5">
          <p className="font-medium">{t('offTitle')}</p>
          {offBrands.length === 0 ? (
            <p className="text-muted-foreground">{t('noneOff')}</p>
          ) : (
            table(offBrands, t('offTitle'))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
