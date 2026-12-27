import { redirect } from 'next/navigation';
import { ACTION_CENTER_TODAY } from '@/lib/action-center/tabs';

// The Action Center's own address, not the home (config/home.ts): it opens
// Actions on Today. The playbook's next steps are on it.
export default function ActionCenterPage() {
  redirect(ACTION_CENTER_TODAY);
}
