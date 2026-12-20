import Link from 'next/link';
import { Bot, CalendarRange, ClipboardCheck, ListChecks, Sparkles } from 'lucide-react';
import { publicOriginFrom } from '@/lib/origin';
import { DISCLAIMER } from '../_components/schedule-ui';
import { CopyButton } from '../_components/copy-button';
import { Card, FOCUS_RING, SectionHeader } from '../_components/ui';

export const dynamic = 'force-dynamic';

export const metadata = { title: '사용 안내 · CertiHelp' };

const SECTION = 'scroll-mt-24 space-y-4';

/** How to use each feature, and how to connect an AI app. Public: no login needed to read it. */
export default function GuidePage() {
  const origin = publicOriginFrom(process.env);
  const mcpUrl = `${origin}/api/mcp`;

  return (
    <div className="space-y-12 break-keep">
      <header className="space-y-2">
        <h1 className="t-page text-slate-900">사용 안내</h1>
        <p className="t-body text-slate-600">
          CertiHelp는 <strong>시험 일정 확인 → 목표 시험 등록 → 문제 풀이와 복습</strong> 순서로 씁니다. 아래 항목마다 해당
          화면으로 바로 갈 수 있습니다.
        </p>
        <nav aria-label="안내 목차" className="flex flex-wrap gap-2 pt-2 text-[14px]">
          {[
            ['#start', '시작하기'],
            ['#features', '기능별 사용법'],
            ['#mcp', 'AI 연결(MCP)'],
            ['#byok', '내 API 키로 생성'],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className={`inline-flex h-8 items-center rounded-full border border-slate-300 bg-white px-3.5 font-medium text-slate-700 hover:bg-slate-50 ${FOCUS_RING}`}
            >
              {label}
            </a>
          ))}
        </nav>
      </header>

      <section id="start" aria-labelledby="start-heading" className={SECTION}>
        <SectionHeader id="start-heading" title="시작하기" />
        <ol className="grid gap-4 md:grid-cols-3">
          <Step n={1} icon={CalendarRange} title="시험 고르기">
            <Link href="/schedules" className={`rounded text-indigo-700 underline ${FOCUS_RING}`}>
              시험 일정
            </Link>
            에서 접수 상태나 자격증으로 골라 보세요. 회차를 정하고 &apos;이 시험 준비하기&apos;를 누르면 목표 시험이 등록됩니다.
          </Step>
          <Step n={2} icon={Sparkles} title="문제 만들기">
            AI 앱을 연결해 문제를 만들거나, 문제 JSON을 직접 가져오거나, 설정에서 내 API 키로 만들 수 있습니다.
          </Step>
          <Step n={3} icon={ClipboardCheck} title="풀고 복습하기">
            연습 모드로 바로 확인하고, 모의고사로 시간을 재고, 틀린 문제는 오답노트에서 다시 풉니다.
          </Step>
        </ol>
      </section>

      <section id="features" aria-labelledby="features-heading" className={SECTION}>
        <SectionHeader id="features-heading" title="기능별 사용법" />
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <table className="w-full text-[15px]">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">기능</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">어디서</th>
                <th scope="col" className="px-4 py-3 font-medium">하는 일</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 align-top">
              <Row name="시험 일정" where={<Link href="/schedules" className="text-indigo-700 hover:underline">시험 일정</Link>} what="접수 중·접수 예정·마감·시험 종료를 목록이나 달력으로 봅니다. 별표로 관심 자격증을 모을 수 있습니다. 접수 전에는 공식 사이트에서 다시 확인하세요." />
              <Row name="캘린더에 추가" where="시험 일정 → 카드의 '캘린더에 추가'" what="접수 시작·마감, 시험일, 발표일을 일정 파일(.ics)로 받습니다. 설정에서 목표 시험과 관심 자격증을 묶은 구독 주소도 만들 수 있습니다." />
              <Row name="목표 시험과 D-day" where={<Link href="/" className="text-indigo-700 hover:underline">홈</Link>} what="회차나 목표 날짜를 정하면 D-day가 보입니다. 진행 상태(준비 중·접수 완료·합격·불합격)를 바꾸거나 목표를 삭제할 수 있습니다." />
              <Row name="내 학습 공간" where={<Link href="/study" className="text-indigo-700 hover:underline">내 학습 공간</Link>} what="문제은행입니다. 목표 시험으로 만들면 과목, 시험 시간, 합격 점수가 자격증 기준으로 채워집니다. 직접 만들 수도 있습니다." />
              <Row name="문제 가져오기" where="학습 공간 → 문제 JSON 가져오기" what="AI가 만든 문제 JSON을 붙여넣어 저장합니다. 잘못된 항목은 이유와 함께 거절되니 고쳐서 다시 넣으세요." />
              <Row name="연습 모드" where="학습 공간 → 연습" what="한 문제씩 풀고 바로 정답과 해설을 봅니다." />
              <Row name="모의고사" where="학습 공간 → 모의고사" what="시험처럼 타이머를 켜고 문제 번호판으로 이동하며 풉니다. 제출 후 한꺼번에 채점합니다." />
              <Row name="오답노트" where="학습 공간 → 오답 다시 풀기" what="가장 최근 답이 틀린 문제만 모아 다시 풉니다. 홈 화면에서 남은 오답 수를 볼 수 있습니다." />
              <Row name="요약본" where="학습 공간 → 요약본" what="정리한 내용을 Markdown으로 저장하고 인쇄(PDF 저장)할 수 있습니다." />
              <Row name="학습 통계" where={<Link href="/" className="text-indigo-700 hover:underline">홈</Link>} what="최근 7일 푼 문제 수와 정답률, 정답률이 낮은 과목 Top 3, 오답 수를 보여 줍니다." />
            </tbody>
          </table>
        </div>
      </section>

      <section id="mcp" aria-labelledby="mcp-heading" className={SECTION}>
        <SectionHeader id="mcp-heading" title="AI 연결(MCP)로 문제 만들기" />
        <p className="t-body text-slate-700">
          Claude 같은 AI 앱이 CertiHelp의 도구로 문제를 저장합니다. API 비용은 AI 앱 쪽 구독에서만 나갑니다. 연결하면 로그인한
          계정의 학습 공간에만 저장됩니다.
        </p>
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-[15px] font-medium text-slate-900">
              <Bot aria-hidden="true" className="h-4 w-4 text-indigo-600" />
              MCP 주소
            </p>
            <CopyButton text={mcpUrl} label="주소 복사" />
          </div>
          <p className="t-num break-all rounded-[10px] bg-slate-100 px-3 py-2 font-mono text-[14px] text-slate-800">{mcpUrl}</p>
        </Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <h3 className="t-section text-slate-900">claude.ai</h3>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[15px] text-slate-700">
              <li>설정 → 커넥터 → 커스텀 커넥터 추가</li>
              <li>위 MCP 주소를 입력</li>
              <li>CertiHelp 로그인 후 &quot;허용&quot; 누르기</li>
              <li>대화에서 &quot;정보처리기사 문제 10개 만들어 저장해 줘&quot;처럼 요청</li>
            </ol>
          </Card>
          <Card>
            <h3 className="t-section text-slate-900">Claude Desktop · Claude Code (내 PC)</h3>
            <p className="mt-2 text-[15px] text-slate-700">
              저장소의 <code className="rounded bg-slate-100 px-1 text-[13px]">apps/mcp/README.md</code>에 설정 파일 예시와 실행
              방법이 있습니다. 내 PC의 데이터베이스 파일을 직접 연결합니다.
            </p>
          </Card>
        </div>
      </section>

      <section id="byok" aria-labelledby="byok-heading" className={SECTION}>
        <SectionHeader id="byok-heading" title="내 API 키로 문제 만들기 (BYOK)" />
        <Card className="space-y-3">
          <ol className="list-decimal space-y-1.5 pl-5 text-[15px] text-slate-700">
            <li>
              <Link href="/settings" className={`rounded text-indigo-700 underline ${FOCUS_RING}`}>
                설정
              </Link>
              에서 Anthropic API 키를 입력합니다.
            </li>
            <li>학습 공간에서 &quot;AI로 문제 생성&quot;을 누르고 과목과 개수를 고릅니다.</li>
          </ol>
          <p className="t-meta">
            키는 이 브라우저(localStorage)에만 저장되고 서버 DB에는 남지 않습니다. 사용 요금은 본인의 Anthropic 계정에 청구됩니다.
          </p>
        </Card>
      </section>

      <p className="t-meta border-t border-slate-200 pt-5">{DISCLAIMER}</p>
    </div>
  );
}

function Step({
  n,
  icon: Icon,
  title,
  children,
}: {
  n: number;
  icon: typeof ListChecks;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex h-full flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-indigo-50 text-indigo-700">
          <Icon aria-hidden="true" className="h-[18px] w-[18px]" />
        </span>
        <p className="t-section text-slate-900">
          <span className="t-num mr-1 text-indigo-700">{n}.</span>
          {title}
        </p>
      </div>
      <p className="t-body text-slate-700">{children}</p>
    </li>
  );
}

function Row({ name, where, what }: { name: string; where: React.ReactNode; what: string }) {
  return (
    <tr>
      <th scope="row" className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
        {name}
      </th>
      <td className="px-4 py-3 text-slate-700">{where}</td>
      <td className="px-4 py-3 text-slate-700">{what}</td>
    </tr>
  );
}
