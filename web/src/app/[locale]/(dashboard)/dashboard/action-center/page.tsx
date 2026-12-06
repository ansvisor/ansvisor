import { redirect } from 'next/navigation';
import { actionCenterLanding } from '@/lib/playbooks/landing';

// The Action Center's own address, not the home (config/home.ts): the
// menu's Action Center opens the brand's playbook until its first wins are
// complete, Today after (actionCenterLanding).
export default async function ActionCenterPage() {
  redirect(await actionCenterLanding());
}
