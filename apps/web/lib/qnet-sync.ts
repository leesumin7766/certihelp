import 'server-only';
import { syncQnetSchedules, todayInSeoul, type SyncSummary } from '@certihelp/core';
import { getDb } from './db';
import { fetchQnetPage } from './qnet-client';

/** One sync run with the live Q-Net client. Used by the daily cron route and the admin "지금 동기화" button. */
export async function runQnetSync(): Promise<SyncSummary> {
  return syncQnetSchedules(await getDb(), { fetchPage: fetchQnetPage, today: todayInSeoul() });
}
