import { getExportBranding, getReportBranding } from '@/lib/actions/white-label';
import { fileWord, withFileWord } from './kit';
import { pdfImage } from './pdf-image';

/**
 * White label on what a page downloads (00429): a CSV's, a sheet's or a
 * Word file's name starts with the agency's name instead of Ansvisor's
 * while the workspace's kit is in use, and a Word file names the agency as
 * its author. The kit is read once a page load, at the first download.
 */

type ExportBranding = { companyName: string | null } | null;

let branding: Promise<ExportBranding> | null = null;

/** The workspace's kit for its downloads; null without one in use. */
export function exportBranding(): Promise<ExportBranding> {
  branding ??= getExportBranding()
    .catch(() => ({ ok: false as const, failure: 'failed' as const }))
    .then((read) => {
      if (read.ok) return read.branding;
      // Not kept: the next download asks again. Meanwhile a name with
      // neither the agency's nor Ansvisor's word.
      branding = null;
      return { companyName: null };
    });
  return branding;
}

/** What a card's picture (lib/card-image.ts) is signed with. */
export interface PictureBranding {
  /** Ansvisor's mark at the bottom: only without a kit in use. */
  footer: boolean;
  /** The workspace's own logo, as a PNG or JPEG data URL. */
  logo: string | null;
}

const pictures = new Map<string, Promise<PictureBranding>>();

/**
 * The kit a brand's card pictures carry, read once a page load. A failed read
 * signs with neither name: Ansvisor's mark must not go to an agency's client
 * by mistake.
 */
export function pictureBranding(brandId: string): Promise<PictureBranding> {
  let reading = pictures.get(brandId);
  if (!reading) {
    reading = getReportBranding(brandId)
      .catch(() => ({ ok: false as const, failure: 'failed' as const }))
      .then(async (read) => {
        if (!read.ok) {
          pictures.delete(brandId);
          return { footer: false, logo: null };
        }
        if (!read.branding) return { footer: true, logo: null };
        return { footer: false, logo: await pdfImage(read.branding.logo) };
      });
    pictures.set(brandId, reading);
  }
  return reading;
}

/** Forgets the kit read, after it changed (Settings › White label). */
export function forgetExportBranding() {
  branding = null;
  pictures.clear();
}

/** The word a download's name starts with (fileWord): the agency's, Ansvisor's, or none. */
export async function exportFileWord(): Promise<string | null> {
  return fileWord(await exportBranding());
}

/** A download's name: `rest` after the agency's word, or Ansvisor's without a kit. */
export async function exportFileName(rest: string, separator = '_'): Promise<string> {
  return withFileWord(await exportFileWord(), rest, separator);
}

/** A Word file's author: the agency with a kit in use; none, as before, without one. */
export async function exportAuthor(): Promise<string | undefined> {
  return (await exportBranding())?.companyName ?? undefined;
}
