import type { ContentDocumentData } from '@/lib/content';

const API = 'https://api.github.com';
const CONTENT_PATH = 'content/content.json';

export class GitHubPublishError extends Error {
  constructor(readonly code: 'github_not_configured' | 'github_publish_failed' | 'github_publish_unverified') {
    super(code);
  }
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

async function githubRequest(path: string, token: string, init?: RequestInit) {
  const response = await fetch(`${API}${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'Elitex-CMS',
      'X-GitHub-Api-Version': '2022-11-28',
      ...init?.headers,
    },
  });
  if (!response.ok) throw new GitHubPublishError('github_publish_failed');
  return response.json() as Promise<Record<string, unknown>>;
}

export async function publishContentToGitHub(content: ContentDocumentData) {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) throw new GitHubPublishError('github_not_configured');

  const repository = process.env.GITHUB_REPOSITORY?.trim() || 'nuhudatti/Elitex-Interior';
  const branch = process.env.GITHUB_BRANCH?.trim() || 'main';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    throw new GitHubPublishError('github_publish_failed');
  }

  try {
    const encodedPath = CONTENT_PATH.split('/').map(encodeURIComponent).join('/');
    const basePath = `/repos/${repository}/contents/${encodedPath}`;
    let existingSha: string | undefined;
    const existing = await fetch(`${API}${basePath}?ref=${encodeURIComponent(branch)}`, {
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'Elitex-CMS',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (existing.ok) {
      const file = (await existing.json()) as { sha?: string };
      existingSha = file.sha;
    } else if (existing.status !== 404) {
      throw new GitHubPublishError('github_publish_failed');
    }

    const update = await githubRequest(basePath, token, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `cms: publish content v${content.schemaVersion || 1} [skip cms-sync]`,
        content: Buffer.from(`${JSON.stringify(content, null, 2)}\n`, 'utf8').toString('base64'),
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });
    const commit = update.commit as { sha?: string } | undefined;
    const updatedFile = update.content as { sha?: string } | undefined;
    if (!commit?.sha || !updatedFile?.sha) {
      throw new GitHubPublishError('github_publish_unverified');
    }

    const verify = await githubRequest(`${basePath}?ref=${encodeURIComponent(branch)}`, token);
    const verifySha = typeof verify.sha === 'string' ? verify.sha : '';
    const verifyContent = typeof verify.content === 'string' ? verify.content : '';
    const decoded = Buffer.from(verifyContent.replace(/\s/g, ''), 'base64').toString('utf8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(decoded);
    } catch {
      throw new GitHubPublishError('github_publish_unverified');
    }
    if (verifySha !== updatedFile.sha || canonicalJson(parsed) !== canonicalJson(content)) {
      throw new GitHubPublishError('github_publish_unverified');
    }

    return { repository, branch, commitSha: commit.sha, fileSha: updatedFile.sha };
  } catch (error) {
    if (error instanceof GitHubPublishError) throw error;
    throw new GitHubPublishError('github_publish_failed');
  }
}