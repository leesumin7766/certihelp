'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { readApiError } from '@/lib/client-api';

/** Question as shown in the dashboard preview (serializable subset of core's Question). */
export interface PreviewQuestion {
  id: number;
  subject: string;
  type: 'multiple_choice' | 'short_answer';
  question: string;
  choices: string[];
  answer: number | string;
  explanation: string;
  difficulty: 'easy' | 'medium' | 'hard';
  /** 'shared': from the certification's bank. Only the admin edits those, so no edit or delete controls here. */
  source?: 'personal' | 'shared';
}

const inputClass =
  'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';
const smallButton = 'rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-50';

/** Preview list of the exam's questions with per-question edit and delete (owner only). */
export function QuestionManageList({ questions }: { questions: PreviewQuestion[] }) {
  return (
    <ul className="divide-y divide-slate-100 border-t border-slate-100">
      {questions.map((q) => (
        <QuestionRow key={q.id} question={q} />
      ))}
    </ul>
  );
}

function QuestionRow({ question }: { question: PreviewQuestion }) {
  const router = useRouter();
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shared = question.source === 'shared';

  async function onDelete() {
    setPending(true);
    setError(null);
    const res = await fetch(`/api/questions/${question.id}`, { method: 'DELETE' });
    setPending(false);
    if (!res.ok) {
      setError(await readApiError(res, '문제를 삭제하지 못했습니다.'));
      return;
    }
    router.refresh();
  }

  if (mode === 'edit') {
    return (
      <li className="px-4 py-3" data-question-id={question.id}>
        <QuestionEditor
          question={question}
          onDone={() => {
            setMode('view');
            router.refresh();
          }}
          onCancel={() => setMode('view')}
        />
      </li>
    );
  }

  return (
    <li
      className="space-y-2 px-4 py-2 text-sm"
      data-question-id={question.id}
      data-source={shared ? 'shared' : 'personal'}
      data-testid="question-item"
    >
      <div className="grid gap-1 sm:grid-cols-[8rem_1fr_5rem_auto]">
        <span className="flex items-start gap-2 text-slate-500">
          {shared && (
            <span data-testid="shared-badge" className="shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-xs font-semibold text-indigo-800">
              공용
            </span>
          )}
          <span>{question.subject}</span>
        </span>
        <span className="text-slate-800">{question.question}</span>
        <span className="text-slate-500 sm:text-right">{question.difficulty}</span>
        {shared ? (
          <span className="text-xs text-slate-400 sm:text-right">관리자 관리</span>
        ) : (
        <span className="flex gap-2 sm:justify-end">
          <button
            type="button"
            data-testid={`question-edit-${question.id}`}
            onClick={() => setMode('edit')}
            className={`${smallButton} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
          >
            수정
          </button>
          <button
            type="button"
            data-testid={`question-delete-${question.id}`}
            onClick={() => setMode(mode === 'delete' ? 'view' : 'delete')}
            className={`${smallButton} border-red-300 bg-white text-red-700 hover:bg-red-50`}
          >
            삭제
          </button>
        </span>
        )}
      </div>
      {mode === 'delete' && (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-red-800" data-testid={`question-delete-confirm-${question.id}`}>
          <span>이 문제를 삭제합니다. 이 문제의 응시 답안도 함께 지워집니다.</span>
          <button
            type="button"
            disabled={pending}
            onClick={() => void onDelete()}
            data-testid={`question-delete-yes-${question.id}`}
            className={`${smallButton} border-red-600 bg-red-600 text-white hover:bg-red-700`}
          >
            정말 삭제
          </button>
          <button type="button" onClick={() => setMode('view')} className={`${smallButton} border-slate-300 bg-white text-slate-700`}>
            취소
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
    </li>
  );
}

/** Inline editor for one question. The whole question is sent; the server validates it (Korean messages). */
export function QuestionEditor({
  question,
  onDone,
  onCancel,
  endpoint,
}: {
  question: PreviewQuestion;
  onDone: () => void;
  onCancel: () => void;
  /** PATCH target. Defaults to the owner's question route; the admin bank passes its own route. */
  endpoint?: string;
}) {
  const isMc = question.type === 'multiple_choice';
  const [subject, setSubject] = useState(question.subject);
  const [text, setText] = useState(question.question);
  const [choicesText, setChoicesText] = useState(question.choices.join('\n'));
  const [answer, setAnswer] = useState(String(question.answer));
  const [explanation, setExplanation] = useState(question.explanation);
  const [difficulty, setDifficulty] = useState(question.difficulty);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSave() {
    setError(null);
    setPending(true);
    const choices = choicesText
      .split('\n')
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    const body = {
      subject,
      type: question.type,
      question: text,
      ...(isMc ? { choices } : {}),
      // Sent as typed: core reads "2" as choice number 2 for multiple choice and rejects other text with a reason.
      answer,
      explanation,
      difficulty,
    };
    const res = await fetch(endpoint ?? `/api/questions/${question.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    setPending(false);
    if (!res.ok) {
      setError(await readApiError(res, '문제를 수정하지 못했습니다.'));
      return;
    }
    onDone();
  }

  return (
    <form
      data-testid={`question-edit-form-${question.id}`}
      className="grid gap-3 rounded-lg border border-indigo-200 bg-indigo-50/40 p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave();
      }}
    >
      <div>
        <label htmlFor={`q${question.id}-subject`} className="block text-sm font-medium text-slate-700">
          과목
        </label>
        <input id={`q${question.id}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} className={inputClass} data-testid="question-edit-subject" />
      </div>
      <div>
        <label htmlFor={`q${question.id}-difficulty`} className="block text-sm font-medium text-slate-700">
          난이도
        </label>
        <select
          id={`q${question.id}-difficulty`}
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value as PreviewQuestion['difficulty'])}
          className={inputClass}
          data-testid="question-edit-difficulty"
        >
          <option value="easy">easy</option>
          <option value="medium">medium</option>
          <option value="hard">hard</option>
        </select>
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`q${question.id}-text`} className="block text-sm font-medium text-slate-700">
          문제
        </label>
        <textarea id={`q${question.id}-text`} rows={3} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} data-testid="question-edit-text" />
      </div>
      {isMc ? (
        <div className="sm:col-span-2">
          <label htmlFor={`q${question.id}-choices`} className="block text-sm font-medium text-slate-700">
            보기 (한 줄에 하나, 2~6개)
          </label>
          <textarea
            id={`q${question.id}-choices`}
            rows={4}
            value={choicesText}
            onChange={(e) => setChoicesText(e.target.value)}
            className={inputClass}
            data-testid="question-edit-choices"
          />
        </div>
      ) : null}
      <div>
        <label htmlFor={`q${question.id}-answer`} className="block text-sm font-medium text-slate-700">
          {isMc ? '정답 번호 (0부터 시작)' : '정답 (문자열)'}
        </label>
        <input
          id={`q${question.id}-answer`}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          inputMode={isMc ? 'numeric' : 'text'}
          className={inputClass}
          data-testid="question-edit-answer"
        />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`q${question.id}-explanation`} className="block text-sm font-medium text-slate-700">
          해설
        </label>
        <textarea
          id={`q${question.id}-explanation`}
          rows={2}
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
          className={inputClass}
          data-testid="question-edit-explanation"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600 sm:col-span-2" data-testid="question-edit-error">
          {error}
        </p>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={pending} data-testid="question-edit-save" className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
          {pending ? '저장 중...' : '저장'}
        </button>
        <button type="button" onClick={onCancel} className="rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50">
          취소
        </button>
      </div>
    </form>
  );
}
