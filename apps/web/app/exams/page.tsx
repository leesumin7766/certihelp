import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/** The old exam list is now "내 학습 공간" (/study). Kept so old links keep working. */
export default function ExamsIndexRedirect() {
  redirect('/study');
}
