import { redirect } from 'next/navigation';
import { withJobId } from '@/config/home';
import { readMyHome } from '@/lib/my-home';

/**
 * Everyone starts on their home (config/home.ts): Brand Visibility's
 * Overview once the brand on screen has answers, else Prompts › Tracked
 * Prompts, or Action Center › Today when neither is on their menu. A first
 * run's job (?jobId=, from setup after purchase or a new brand) opens
 * Tracked Prompts and comes along for TrackingJobHandoff. A sign-in with no
 * page asked for comes here with ?start= (START_PATH): with the new Chat on,
 * it opens where the person chose in Settings › Appearance (readMyHome's
 * `start`).
 */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ jobId?: string | string[]; start?: string | string[] }>;
}) {
  const { jobId, start } = await searchParams;
  const job = typeof jobId === 'string' ? jobId : null;
  redirect(
    withJobId(
      await readMyHome({ firstRun: job !== null, start: start !== undefined && job === null }),
      job,
    ),
  );
}
