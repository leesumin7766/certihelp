import { requireUser } from '@/lib/session';
import { ConsentForm } from './consent-form';

export const dynamic = 'force-dynamic';

/** Reached from the OAuth authorize endpoint after sign-in: the user allows or denies the external app (MCP connector). */
export default async function ConsentPage() {
  await requireUser();
  return <ConsentForm />;
}
