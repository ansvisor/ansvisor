'use client';

import { useUserRole } from '@/hooks/use-user-role';
import { YourEmailsCard } from '@/components/settings/your-emails-card';
import { OutsideRecipientsCard } from '@/components/settings/outside-recipients-card';
import { VisibilityAlertsCard } from '@/components/settings/visibility-alerts-card';
import { ChangeAlertsCard } from '@/components/settings/change-alerts-card';

/**
 * Settings › Notifications: one place for every e-mail. "Your e-mails" is
 * each person's own choices (00554); Admins and Managers set, per brand, the
 * Visibility score below which its people get an e-mail (00607) and how far
 * a brand's or a competitor's numbers must move for a change alert (00691);
 * Admins also
 * set, per brand, who outside the workspace gets its Daily Pulse and AI
 * Traffic weekly digest.
 */
export function NotificationsSection() {
  const { canAdmin, canManage } = useUserRole();
  return (
    <div className="space-y-6">
      <YourEmailsCard />
      {canManage && <VisibilityAlertsCard />}
      {canManage && <ChangeAlertsCard />}
      {canAdmin && <OutsideRecipientsCard />}
    </div>
  );
}
