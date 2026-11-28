import assert from 'node:assert/strict';
import { GitHubPublishError, publishContentToGitHub } from '@/lib/github-publish';
import type { ContentDocumentData } from '@/lib/content';

const content = {
  schemaVersion: 1,
  site: { name: 'github-publish-roundtrip-test' },
  pages: {},
} as unknown as ContentDocumentData;
const originalFetch = globalThis.fetch;
const previousToken = process.env.GITHUB_TOKEN;
let reads = 0;
let writtenContent = '';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

async function main() {
  process.env.GITHUB_TOKEN = 'test-token';
  globalThis.fetch = async (_input, init) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('authorization'), 'Bearer test-token');

    if (init?.method === 'PUT') {
      const request = JSON.parse(String(init.body)) as { content: string; branch: string };
      assert.equal(request.branch, 'main');
      writtenContent = request.content;
      return jsonResponse({ commit: { sha: 'commit-test' }, content: { sha: 'file-test' } });
    }

    reads += 1;
    if (reads === 1) return jsonResponse({ sha: 'old-file' });
    return jsonResponse({ sha: 'file-test', content: writtenContent });
  };

  try {
    const result = await publishContentToGitHub(content);
    assert.equal(result.commitSha, 'commit-test');
    assert.equal(result.fileSha, 'file-test');
    assert.equal(reads, 2);

    delete process.env.GITHUB_TOKEN;
    await assert.rejects(
      () => publishContentToGitHub(content),
      (error: unknown) => error instanceof GitHubPublishError && error.code === 'github_not_configured'
    );

    console.log(JSON.stringify({ ok: true, commitSha: result.commitSha, fileSha: result.fileSha }));
  } finally {
    globalThis.fetch = originalFetch;
    if (previousToken === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = previousToken;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'GitHub publish verification failed');
  process.exitCode = 1;
});