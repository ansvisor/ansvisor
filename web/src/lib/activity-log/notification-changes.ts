import {
  NOTIFICATION_KIND_SPECS,
  choicesFromRows,
  type NotificationFrequency,
  type NotificationKind,
  type NotificationPreferenceRow,
} from '@/lib/notification-preferences';

/** What a save changed: the e-mails turned on, turned off, or sent at another pace. */
export interface NotificationChanges {
  on: NotificationKind[];
  off: NotificationKind[];
  changed: NotificationKind[];
  /** How many brands had a choice of their own changed. */
  brands: number;
}

/**
 * What a save changed in a person's e-mail choices, from the rows before and
 * after it: null for nothing. A kind counts once: as turned on or off when
 * its All my brands choice was, else as changed. No rows before are the
 * defaults, as the page shows them.
 */
export function notificationChanges(
  before: NotificationPreferenceRow[],
  after: NotificationPreferenceRow[],
): NotificationChanges | null {
  const was = choicesFromRows(before);
  const is = choicesFromRows(after);
  const own = (choices: typeof was, brandId: string, kind: NotificationKind) =>
    choices.brands[brandId]?.[kind] as NotificationFrequency | undefined;
  const brandIds = [...new Set([...Object.keys(was.brands), ...Object.keys(is.brands)])];
  const changes: NotificationChanges = { on: [], off: [], changed: [], brands: 0 };
  const brands = new Set<string>();
  for (const { kind } of NOTIFICATION_KIND_SPECS) {
    const differing = brandIds.filter((id) => own(was, id, kind) !== own(is, id, kind));
    differing.forEach((id) => brands.add(id));
    const [from, to] = [was.all[kind], is.all[kind]];
    if (from === to) {
      if (differing.length > 0) changes.changed.push(kind);
    } else if (from === 'off') changes.on.push(kind);
    else if (to === 'off') changes.off.push(kind);
    else changes.changed.push(kind);
  }
  changes.brands = brands.size;
  return changes.on.length + changes.off.length + changes.changed.length > 0 ? changes : null;
}
