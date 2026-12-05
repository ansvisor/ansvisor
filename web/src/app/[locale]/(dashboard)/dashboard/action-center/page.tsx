import { redirect } from 'next/navigation';
import { ACTION_CENTER_TODAY } from '@/lib/action-center/tabs';

// Today is where the Action Center opens. Its own address, not the home
// (config/home.ts), so the menu's Action Center always opens it.
export default function ActionCenterPage() {
  redirect(ACTION_CENTER_TODAY);
}
