/**
 * BYOK settings shared by the client components. The API key lives only in this browser's
 * localStorage; it is never written to the database and is sent only as a request header
 * to the generate route. Importing this module from server code is harmless (it reads nothing until called).
 */

export const API_KEY_STORAGE = 'certihelp.apiKey';
export const MODEL_STORAGE = 'certihelp.model';

export const MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'] as const;
export type ModelId = (typeof MODELS)[number];
export const DEFAULT_MODEL: ModelId = 'claude-haiku-5-5';

export function isModelId(value: unknown): value is ModelId {
  return typeof value === 'string' && (MODELS as readonly string[]).includes(value);
}

export function readStoredKey(): string | null {
  const key = window.localStorage.getItem(API_KEY_STORAGE);
  return key && key.trim() !== '' ? key.trim() : null;
}

export function readStoredModel(): ModelId {
  const model = window.localStorage.getItem(MODEL_STORAGE);
  return isModelId(model) ? model : DEFAULT_MODEL;
}
