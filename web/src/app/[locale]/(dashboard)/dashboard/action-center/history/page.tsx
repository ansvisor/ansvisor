import { redirect } from 'next/navigation';

// History moved into Actions (unified work, PR 6b): past actions are on
// Actions › List, its Scorecard on Actions › Summary. Links to the old route
// (bookmarks, e-mails, Chat answers, Help) land on the List's completed ones.
export default function ActionCenterHistoryPage() {
  redirect('/dashboard/action-center/actions?status=completed');
}
