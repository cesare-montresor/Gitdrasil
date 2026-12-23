import { GoogleGenAI } from '@google/genai';

export type AiProviderBackend = 'gemini' | 'openai' | 'anthropic';

export interface AiBackendStatus {
  id: AiProviderBackend;
  label: string;
  model: string;
  configured: boolean;
  envVar: string;
}

export function getAiBackendsStatus(): AiBackendStatus[] {
  return [
    {
      id: 'gemini',
      label: 'Google Gemini (Built-in)',
      model: 'gemini-helium',
      configured: Boolean(process.env['GEMINI_API_KEY']),
      envVar: 'GEMINI_API_KEY',
    },
    {
      id: 'openai',
      label: 'OpenAI API',
      model: process.env['OPENAI_MODEL'] || 'gpt-4o-mini',
      configured: Boolean(process.env['OPENAI_API_KEY']),
      envVar: 'OPENAI_API_KEY',
    },
    {
      id: 'anthropic',
      label: 'Anthropic Claude API',
      model: process.env['ANTHROPIC_MODEL'] || 'claude-3-5-sonnet-latest',
      configured: Boolean(process.env['ANTHROPIC_API_KEY']),
      envVar: 'ANTHROPIC_API_KEY',
    },
  ];
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function runStructuredPrompt<T>(
  backend: AiProviderBackend,
  systemInstruction: string,
  userPrompt: string,
  jsonSchema: Record<string, unknown>,
  thinkingLevel: 'low' | 'medium' = 'low'
): Promise<T> {
  if (backend === 'openai') {
    const apiKey = process.env['OPENAI_API_KEY'];
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY is not set in Settings > Secrets. Switch to Gemini or add OPENAI_API_KEY.');
    }
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env['OPENAI_MODEL'] || 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: `${systemInstruction}\nReturn valid JSON only.` },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!resp.ok) {
      throw new Error(`OpenAI API returned ${resp.status}`);
    }
    const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('Empty response from OpenAI API.');
    return JSON.parse(text) as T;
  }

  if (backend === 'anthropic') {
    const apiKey = process.env['ANTHROPIC_API_KEY'];
    if (!apiKey) {
      throw new Error('ANTHROPIC_API_KEY is not set in Settings > Secrets. Switch to Gemini or add ANTHROPIC_API_KEY.');
    }
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env['ANTHROPIC_MODEL'] || 'claude-3-5-sonnet-latest',
        max_tokens: 2048,
        system: `${systemInstruction}\nRespond ONLY with raw valid JSON matching the requested schema, with no markdown fences.`,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!resp.ok) {
      throw new Error(`Anthropic API returned ${resp.status}`);
    }
    const data = (await resp.json()) as { content?: Array<{ type: string; text?: string }> };
    const raw = data.content?.find((c) => c.type === 'text')?.text?.trim() || '';
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/, '');
    return JSON.parse(cleaned) as T;
  }

  // Default: Google Gemini via @google/genai Interactions API
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: userPrompt,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: thinkingLevel },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: jsonSchema,
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('No output returned by Gemini.');
  }
  return JSON.parse(text) as T;
}

export interface CommitSuggestion {
  summary: string;
  body: string;
}

export async function generateCommitMessage(params: {
  backend: AiProviderBackend;
  style: 'conventional' | 'concise' | 'detailed';
  branchName: string;
  changes: Array<{ path: string; status: string; diffPreview: string }>;
}): Promise<CommitSuggestion> {
  const styleGuide =
    params.style === 'conventional'
      ? 'Use Conventional Commits format for the summary (e.g., "feat(scope): ...", "fix: ...", "refactor: ..."). Keep summary <= 72 chars. Provide 2-4 concise bullet points in the body.'
      : params.style === 'concise'
        ? 'Write a crisp, imperative summary (<= 65 chars) and leave the body short (1 sentence or empty).'
        : 'Write a clear imperative summary (<= 72 chars) and a thorough multi-line body explaining what changed and why.';

  const diffSummary = params.changes
    .slice(0, 12)
    .map(
      (c) =>
        `File: ${c.path} (${c.status})\n${c.diffPreview.slice(0, 2400)}`
    )
    .join('\n\n---\n\n');

  const prompt = `Branch: ${params.branchName}\nStyle: ${params.style}\n\nChanges:\n${diffSummary}`;

  return runStructuredPrompt<CommitSuggestion>(
    params.backend,
    `You are a senior software engineer writing high-signal Git commit messages. ${styleGuide}`,
    prompt,
    {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'Single-line Git commit summary under 72 characters.' },
        body: { type: 'string', description: 'Optional extended commit body explaining motivation and key changes.' },
      },
      required: ['summary', 'body'],
    },
    'low'
  );
}

export interface ConflictAdviceResult {
  summary: string;
  riskLevel: 'low' | 'medium' | 'high';
  recommendation: string;
  hunkAdvice: Array<{
    blockId: string;
    recommendedChoice: 'ours' | 'theirs' | 'both' | 'custom';
    reason: string;
  }>;
  suggestedMergedContent: string;
}

export async function generateConflictAdvice(params: {
  backend: AiProviderBackend;
  path: string;
  targetBranch: string;
  sourceBranch: string;
  baseContent: string;
  oursContent: string;
  theirsContent: string;
  conflictBlocks: Array<{
    id: string;
    baseLines: string[];
    oursLines: string[];
    theirsLines: string[];
  }>;
}): Promise<ConflictAdviceResult> {
  const prompt = [
    `File: ${params.path}`,
    `Target branch (Current / Ours): ${params.targetBranch}`,
    `Source branch (Incoming / Theirs): ${params.sourceBranch}`,
    '',
    '=== BASE (Common Ancestor) ===',
    params.baseContent.slice(0, 5000),
    '',
    '=== CURRENT (Ours / HEAD) ===',
    params.oursContent.slice(0, 5000),
    '',
    '=== INCOMING (Theirs) ===',
    params.theirsContent.slice(0, 5000),
    '',
    '=== CONFLICT BLOCKS ===',
    JSON.stringify(params.conflictBlocks, null, 2),
  ].join('\n');

  return runStructuredPrompt<ConflictAdviceResult>(
    params.backend,
    'You are an expert staff engineer resolving a 3-way Git merge conflict. Analyze the common ancestor (base), current branch (ours), and incoming branch (theirs). Preserve non-conflicting improvements from BOTH branches whenever logically compatible, explain risks clearly, recommend a choice per blockId, and output the complete clean merged file in suggestedMergedContent with zero Git conflict markers.',
    prompt,
    {
      type: 'object',
      properties: {
        summary: { type: 'string', description: '1-2 sentence explanation of why both branches conflicted.' },
        riskLevel: { type: 'string', enum: ['low', 'medium', 'high'] },
        recommendation: { type: 'string', description: 'Actionable merge strategy recommendation.' },
        hunkAdvice: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              blockId: { type: 'string' },
              recommendedChoice: { type: 'string', enum: ['ours', 'theirs', 'both', 'custom'] },
              reason: { type: 'string' },
            },
            required: ['blockId', 'recommendedChoice', 'reason'],
          },
        },
        suggestedMergedContent: {
          type: 'string',
          description: 'Complete cleanly resolved file contents combining the best compatible changes.',
        },
      },
      required: ['summary', 'riskLevel', 'recommendation', 'hunkAdvice', 'suggestedMergedContent'],
    },
    'medium'
  );
}

export interface MergeReviewAdvice {
  summary: string;
  riskLevel: 'low' | 'medium' | 'high';
  potentialConflicts: string[];
  checklist: string[];
}

export async function generateMergeReviewAdvice(params: {
  backend: AiProviderBackend;
  sourceBranch: string;
  targetBranch: string;
  title: string;
  changes: Array<{ path: string; status: string; diffPreview: string }>;
}): Promise<MergeReviewAdvice> {
  const prompt = [
    `Pull Request: ${params.title}`,
    `Merging ${params.sourceBranch} -> ${params.targetBranch}`,
    '',
    params.changes
      .slice(0, 10)
      .map((c) => `File: ${c.path} (${c.status})\n${c.diffPreview.slice(0, 2000)}`)
      .join('\n\n---\n\n'),
  ].join('\n');

  return runStructuredPrompt<MergeReviewAdvice>(
    params.backend,
    'You are a principal engineer reviewing a branch merge / pull request. Identify merge risk, potential integration pitfalls, and a brief pre-merge checklist.',
    prompt,
    {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        riskLevel: { type: 'string', enum: ['low', 'medium', 'high'] },
        potentialConflicts: { type: 'array', items: { type: 'string' } },
        checklist: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary', 'riskLevel', 'potentialConflicts', 'checklist'],
    },
    'low'
  );
}

export interface FileHistoryAiSummary {
  overview: string;
  evolutionHighlights: string[];
  stabilityNote: string;
}

export async function generateFileHistorySummary(params: {
  backend: AiProviderBackend;
  path: string;
  entries: Array<{
    shortId: string;
    date: string;
    author: string;
    status: string;
    additions: number;
    deletions: number;
    summary: string;
    symbols: string[];
  }>;
}): Promise<FileHistoryAiSummary> {
  const timeline = params.entries
    .slice(0, 20)
    .map(
      (e) =>
        `${e.shortId} | ${e.date} | ${e.author} | ${e.status} (+${e.additions}/-${e.deletions}) | ${e.summary}${
          e.symbols.length ? ` [symbols: ${e.symbols.join(', ')}]` : ''
        }`
    )
    .join('\n');

  return runStructuredPrompt<FileHistoryAiSummary>(
    params.backend,
    'You are a senior software architect summarizing the Git evolution of a single source file. Provide a crisp 2-sentence overview of the file purpose and how it evolved, 2-4 concise milestone bullets, and a 1-sentence maintenance/stability observation.',
    `File path: ${params.path}\n\nCommit timeline (newest first):\n${timeline}`,
    {
      type: 'object',
      properties: {
        overview: { type: 'string', description: 'Concise 2-sentence architectural summary of the file evolution.' },
        evolutionHighlights: {
          type: 'array',
          items: { type: 'string' },
          description: '2-4 short milestone bullets tracing major changes.',
        },
        stabilityNote: { type: 'string', description: 'One concise sentence on churn, ownership, or stability.' },
      },
      required: ['overview', 'evolutionHighlights', 'stabilityNote'],
    },
    'low'
  );
}
