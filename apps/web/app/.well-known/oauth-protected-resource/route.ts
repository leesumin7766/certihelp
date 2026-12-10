import { protectedResourceMetadata } from '@/lib/discovery';
import { preflight } from '@/lib/cors';

export const dynamic = 'force-dynamic';

export const GET = () => protectedResourceMetadata();
export const OPTIONS = (req: Request) => preflight(req);
