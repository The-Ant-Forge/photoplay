import { execFileSync } from 'node:child_process'
import { access, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { BackgroundIndex } from '../src/backgrounds.ts'
import { checkOutput } from './check-output.ts'
import { loadConfig } from './publish.ts'
import type { PublishConfig } from './publish.ts'

const ACCOUNT = 'The-Ant-Forge'
const REPOSITORY = `https://github.com/${ACCOUNT}/photoplay.git`
const BRANCH = 'gh-pages'

/** Refuses photos locked before the latest settings, which could still include something since taken out. */
export async function checkPrepared(settingsPath: string, indexPath: string): Promise<void> {
  const [settings, index] = await Promise.all([stat(settingsPath), stat(indexPath).catch(() => null)])
  if (!index || index.mtimeMs < settings.mtimeMs) throw new Error('The photos have not been locked since the settings changed. Run "pnpm library" first.')
}

/** Makes a built site ready to go online, or throws if it holds anything private. */
export async function prepareDeploy(distDir: string, config: PublishConfig): Promise<void> {
  await access(join(distDir, 'library', 'index.json')).catch(() => {
    throw new Error('The locked photos are missing. Run "pnpm library" first.')
  })
  await dropLocalBackgrounds(join(distDir, 'backgrounds'))
  const problems = await checkOutput(distDir, config, { allowLocalOnly: false })
  if (problems.length > 0) throw new Error(`Nothing was put online:\n  ${problems.join('\n  ')}`)
  // Tells GitHub Pages to serve the files as they are.
  await writeFile(join(distDir, '.nojekyll'), '')
}

async function dropLocalBackgrounds(dir: string): Promise<void> {
  const path = join(dir, 'index.json')
  const index: BackgroundIndex = JSON.parse(await readFile(path, 'utf8'))
  for (const { file } of index.filter((b) => b.localOnly)) await rm(join(dir, file), { force: true })
  await writeFile(path, JSON.stringify(index.filter((b) => !b.localOnly)))
}

function run(command: string, args: string[], env: Record<string, string> = {}): string {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ...env } }).trim()
}

/** Replaces the live site with one fresh commit, so older versions of the photos do not pile up in its history. */
async function push(distDir: string): Promise<void> {
  const gitDir = await mkdtemp(join(tmpdir(), 'photoplay-deploy-'))
  const git = (...args: string[]) => run('git', args, { GIT_DIR: gitDir, GIT_WORK_TREE: resolve(distDir) })
  const [name, email] = ['user.name', 'user.email'].map((key) => run('git', ['config', '--local', key]))
  if (!email.endsWith('@users.noreply.github.com')) throw new Error('This would publish a personal email address. Set the noreply one first.')
  try {
    git('init', '--quiet', '-b', BRANCH)
    git('config', 'core.autocrlf', 'false')
    git('add', '--all')
    git('-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '--quiet', '-m', 'Publish site')
    // Two GitHub accounts are signed in on this computer. This always uses the active one, which main() has checked.
    git('-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'push', '--force', REPOSITORY, BRANCH)
  } finally {
    await rm(gitDir, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  const config = await loadConfig()
  await checkPrepared('publish.config.json', join('public', 'library', 'index.json'))
  const account = run('gh', ['api', 'user', '--jq', '.login'])
  if (account !== ACCOUNT) throw new Error(`Signed in to GitHub as ${account}. Run "gh auth switch --user ${ACCOUNT}" first.`)
  const node = (script: string, ...args: string[]) => run(process.execPath, [script, ...args])
  node('node_modules/vitest/vitest.mjs', 'run')
  node('node_modules/typescript/bin/tsc', '--noEmit')
  node('node_modules/vite/bin/vite.js', 'build')
  await prepareDeploy('dist', config)
  await push('dist')
  console.log(`Published. It can take a minute to appear at https://${ACCOUNT.toLowerCase()}.github.io/photoplay/`)
}

if (import.meta.main) {
  main().catch((error: Error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
