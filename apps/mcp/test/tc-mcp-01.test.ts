import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connectInMemory, type Harness } from './helpers';

const TOOLS = [
  'list_exams',
  'create_exam',
  'add_material',
  'search_materials',
  'save_questions',
  'list_questions',
  'get_stats',
  'get_wrong_answers',
  'save_summary',
];
const PROMPTS = ['generate_questions', 'make_summary'];

describe('TC-MCP-01 server exposes 9 tools and 2 prompts', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await connectInMemory();
  });
  afterEach(async () => {
    await h.close();
  });

  it('lists exactly the 9 tool names', async () => {
    const { tools } = await h.client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOLS].sort());
  });

  it('lists exactly the 2 prompt names with their arguments', async () => {
    const { prompts } = await h.client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual([...PROMPTS].sort());
    const gen = prompts.find((p) => p.name === 'generate_questions')!;
    expect(gen.arguments?.map((a) => [a.name, a.required ?? false])).toEqual([
      ['exam_id', true],
      ['subject', false],
      ['count', false],
    ]);
    const sum = prompts.find((p) => p.name === 'make_summary')!;
    expect(sum.arguments?.map((a) => a.name)).toEqual(['exam_id', 'subject']);
  });

  it('save_questions schema documents the question JSON format', async () => {
    const { tools } = await h.client.listTools();
    const save = tools.find((t) => t.name === 'save_questions')!;
    expect(save.description).toContain('multiple_choice');
    expect(save.description).toContain('answer');
    expect(save.description).toContain('0부터');
    expect(JSON.stringify(save.inputSchema)).toContain('questions');
  });

  it('prompts render a user message that names the workflow', async () => {
    const gen = await h.client.getPrompt({ name: 'generate_questions', arguments: { exam_id: '1', count: '3' } });
    const text = (gen.messages[0].content as { text: string }).text;
    expect(text).toContain('save_questions');
    expect(text).toContain('exam_id=1');
    expect(text).toContain('3개');

    const sum = await h.client.getPrompt({ name: 'make_summary', arguments: { exam_id: '2', subject: '운영체제' } });
    const stext = (sum.messages[0].content as { text: string }).text;
    expect(stext).toContain('save_summary');
    expect(stext).toContain('운영체제');
  });
});
