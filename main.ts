import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ENTRY_NAME = 'catballdev_boost-x-daily-20261202-0600';
const MIN_POSTS = 1;
const MAX_POSTS = 15;
const ALLOWED_HOSTS = new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com']);
const STATUS_PATH_PATTERN = /^\/[A-Za-z0-9_]+\/status\/(\d+)$/;

interface PostsManifest {
  posts: string[];
}

function showUsage(): void {
  console.log(
    `Usage: node main.ts [--help]\n\n` +
      `Validates POSTS.json from MAKEFUN_BOT_DIR (default: /bot) and writes\n` +
      `a byte-identical copy to MAKEFUN_OUTPUT_DIR/POSTS.json (default: /output).`
  );
}

function exitWithError(message: string): never {
  console.error(`[${ENTRY_NAME}] error: ${message}`);
  process.exit(1);
}

function parseStatusAddress(value: unknown, index: number): string {
  if (typeof value !== 'string' || value.length === 0) {
    exitWithError(`posts[${index}] must be a non-empty string`);
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(value);
  } catch {
    exitWithError(`posts[${index}] is not a valid URL: ${value}`);
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    exitWithError(`posts[${index}] must use http or https scheme: ${value}`);
  }

  const host = parsedUrl.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    exitWithError(`posts[${index}] must be hosted on x.com or twitter.com (got "${host}")`);
  }

  const match = STATUS_PATH_PATTERN.exec(parsedUrl.pathname);
  if (!match) {
    exitWithError(`posts[${index}] does not look like an X status address: ${value}`);
  }

  return match[1];
}

function validateManifest(data: unknown): PostsManifest {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    exitWithError('POSTS.json root value must be a JSON object');
  }

  const candidate = data as Record<string, unknown>;
  if (!Array.isArray(candidate.posts)) {
    exitWithError('POSTS.json must contain a "posts" array');
  }

  const count = candidate.posts.length;
  if (count < MIN_POSTS || count > MAX_POSTS) {
    exitWithError(`"posts" must contain between ${MIN_POSTS} and ${MAX_POSTS} entries (found ${count})`);
  }

  const seenPostIds = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const postId = parseStatusAddress(candidate.posts[i], i);
    const previousIndex = seenPostIds.get(postId);
    if (previousIndex !== undefined) {
      exitWithError(`posts[${i}] duplicates post id ${postId} from posts[${previousIndex}]`);
    }
    seenPostIds.set(postId, i);
  }

  return { posts: candidate.posts as string[] };
}

function run(): void {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    showUsage();
    process.exit(0);
  }

  const botDir = process.env.MAKEFUN_BOT_DIR || '/bot';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const sourcePath = join(botDir, 'POSTS.json');
  const destinationPath = join(outputDir, 'POSTS.json');

  let rawBytes: Buffer;
  try {
    rawBytes = readFileSync(sourcePath);
  } catch (err) {
    exitWithError(`failed to read ${sourcePath}: ${(err as Error).message}`);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBytes.toString('utf8'));
  } catch (err) {
    exitWithError(`failed to parse ${sourcePath} as JSON: ${(err as Error).message}`);
  }

  const manifest = validateManifest(parsedJson);
  const postCount = manifest.posts.length;
  const postLabel = postCount === 1 ? 'post' : 'posts';
  console.log(`[${ENTRY_NAME}] handing in ${postCount} ${postLabel} -> ${destinationPath}`);

  const tempPath = join(outputDir, `.POSTS.json.tmp.${process.pid}`);
  try {
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(tempPath, rawBytes);
    renameSync(tempPath, destinationPath);
  } catch (err) {
    try {
      unlinkSync(tempPath);
    } catch {
      // Ignore cleanup failure when the temporary file was not created.
    }
    exitWithError(`failed to write ${destinationPath}: ${(err as Error).message}`);
  }
}

run();
