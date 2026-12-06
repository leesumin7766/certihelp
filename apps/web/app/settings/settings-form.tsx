'use client';

import { useEffect, useState } from 'react';
import {
  API_KEY_STORAGE,
  DEFAULT_MODEL,
  MODEL_STORAGE,
  MODELS,
  type ModelId,
  isModelId,
  readStoredKey,
  readStoredModel,
} from '@/lib/byok';

const inputClass =
  'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';

export function SettingsForm() {
  const [loaded, setLoaded] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [draftKey, setDraftKey] = useState('');
  const [model, setModel] = useState<ModelId>(DEFAULT_MODEL);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setHasKey(readStoredKey() !== null);
    setModel(readStoredModel());
    setLoaded(true);
  }, []);

  function onSave() {
    const key = draftKey.trim();
    if (key === '' && !hasKey) {
      setStatus({ kind: 'error', text: 'API 키를 입력하세요.' });
      return;
    }
    if (key !== '') {
      window.localStorage.setItem(API_KEY_STORAGE, key);
      setHasKey(true);
    }
    window.localStorage.setItem(MODEL_STORAGE, model);
    setDraftKey(''); // do not keep the key in the DOM after saving
    setStatus({ kind: 'ok', text: '저장되었습니다. 이 브라우저에만 보관됩니다.' });
  }

  function onDelete() {
    window.localStorage.removeItem(API_KEY_STORAGE);
    setHasKey(false);
    setDraftKey('');
    setStatus({ kind: 'ok', text: 'API 키를 삭제했습니다.' });
  }

  function onModelChange(value: string) {
    if (isModelId(value)) setModel(value);
  }

  return (
    <form
      className="space-y-5 rounded-lg border border-slate-200 bg-white p-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
      autoComplete="off"
    >
      <p data-testid="key-state" className="text-sm">
        {!loaded ? '불러오는 중...' : hasKey ? (
          <span className="font-medium text-emerald-700">API 키가 이 브라우저에 저장되어 있습니다.</span>
        ) : (
          <span className="text-slate-600">저장된 API 키가 없습니다.</span>
        )}
      </p>

      <div>
        <label htmlFor="api-key" className="block text-sm font-medium text-slate-700">
          Anthropic API 키
        </label>
        <input
          id="api-key"
          name="api-key"
          type="password"
          data-testid="api-key-input"
          value={draftKey}
          onChange={(e) => setDraftKey(e.target.value)}
          placeholder={hasKey ? '새 키를 입력하면 교체됩니다' : 'sk-ant-...'}
          autoComplete="off"
          spellCheck={false}
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor="model" className="block text-sm font-medium text-slate-700">
          모델
        </label>
        <select
          id="model"
          data-testid="model-select"
          value={model}
          onChange={(e) => onModelChange(e.target.value)}
          className={inputClass}
        >
          {MODELS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          data-testid="save-settings"
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          저장
        </button>
        <button
          type="button"
          data-testid="delete-key"
          onClick={onDelete}
          disabled={!hasKey}
          className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          키 삭제
        </button>
      </div>

      {status && (
        <p
          role="status"
          data-testid="settings-status"
          className={`text-sm ${status.kind === 'ok' ? 'text-emerald-700' : 'text-red-700'}`}
        >
          {status.text}
        </p>
      )}
    </form>
  );
}
