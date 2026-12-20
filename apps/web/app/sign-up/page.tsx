import { redirect } from 'next/navigation';
import { AuthForm } from '../auth-form';
import { getCurrentUser } from '@/lib/session';
import { safeNext } from '@/lib/safe-next';
import { isGoogleConfigured } from '@/lib/google';
import { publicOriginFrom } from '@/lib/origin';

export const dynamic = 'force-dynamic';

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const raw = (await searchParams).next;
  const next = safeNext(Array.isArray(raw) ? raw[0] : raw);
  if (await getCurrentUser()) redirect(next);
  return (
    <AuthForm
      mode="sign-up"
      next={next}
      googleEnabled={isGoogleConfigured()}
      canonicalOrigin={publicOriginFrom(process.env)}
    />
  );
}
