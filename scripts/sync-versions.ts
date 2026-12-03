/**
 * Synchronizes package versions, internal `jsr:@html-props/*` dependency ranges,
 * template/app manifests, and `deno.lock` across the html-props monorepo.
 *
 * Usage:
 *   deno task version:sync                  # Sync all manifests + deno.lock to root deno.json version
 *   deno task version:sync 1.0.0            # Set root + all manifests + deno.lock to 1.0.0
 *   deno task version:sync --check          # Verify all manifests + deno.lock match root deno.json version
 *   deno task version:sync --check 1.0.0    # Verify root + all manifests + deno.lock match 1.0.0
 */

export const PUBLISHABLE_PACKAGES: readonly string[] = [
  'src/signals',
  'src/jsx',
  'src/core',
  'src/built-ins',
  'src/create',
  'src/layout',
];

export const CONSUMER_MANIFESTS: readonly string[] = [
  'src/create/template/deno.json',
  'src/landing/deno.json',
];

const SEMVER_REGEX =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?$/;

const INTERNAL_SPECIFIER_REGEX = /^jsr:@html-props\/([^@]+)@.+$/;

export interface DenoManifest {
  name?: string;
  version?: string;
  imports?: Record<string, string>;
  [key: string]: unknown;
}

export interface LockfileData {
  workspace?: {
    dependencies?: string[];
    members?: Record<string, { dependencies?: string[] }>;
  };
  [key: string]: unknown;
}

export interface SyncOptions {
  rootDir?: string;
  targetVersion?: string;
  checkOnly?: boolean;
  skipLock?: boolean;
  skipFmt?: boolean;
}

export interface SyncResult {
  version: string;
  updatedFiles: string[];
  mismatches: string[];
}

export function isValidSemver(version: string): boolean {
  return SEMVER_REGEX.test(version);
}

export function rewriteInternalSpecifier(specifier: string, targetVersion: string): string {
  const match = INTERNAL_SPECIFIER_REGEX.exec(specifier);
  if (!match) return specifier;
  return `jsr:@html-props/${match[1]}@^${targetVersion}`;
}

export function syncManifestObject(
  manifest: DenoManifest,
  targetVersion: string,
  options: { updateVersion: boolean; path: string },
): { changed: boolean; mismatches: string[] } {
  let changed = false;
  const mismatches: string[] = [];

  if (options.updateVersion) {
    if (manifest.version !== targetVersion) {
      mismatches.push(`${options.path}: version is "${manifest.version ?? '<missing>'}", expected "${targetVersion}"`);
      manifest.version = targetVersion;
      changed = true;
    }
  }

  if (manifest.imports && typeof manifest.imports === 'object') {
    for (const [key, value] of Object.entries(manifest.imports)) {
      if (typeof value !== 'string') continue;
      const expected = rewriteInternalSpecifier(value, targetVersion);
      if (expected !== value) {
        mismatches.push(`${options.path}: imports["${key}"] is "${value}", expected "${expected}"`);
        manifest.imports[key] = expected;
        changed = true;
      }
    }
  }

  return { changed, mismatches };
}

export function expectedLockfileRange(targetVersion: string): string {
  const match = SEMVER_REGEX.exec(targetVersion);
  if (!match) return `^${targetVersion}`;
  const [, majorStr, minorStr, patchStr] = match;
  const hasPrerelease = targetVersion.includes('-');
  if (!hasPrerelease) {
    const major = Number(majorStr);
    const minor = Number(minorStr);
    const patch = Number(patchStr);
    if (major >= 1 && minor === 0 && patch === 0) {
      return `${major}`;
    }
    if (major === 0 && minor >= 1 && patch === 0) {
      return `0.${minor}`;
    }
  }
  return `^${targetVersion}`;
}

export function checkLockfileInternalRanges(lockfile: LockfileData, targetVersion: string): string[] {
  const mismatches: string[] = [];
  const members = lockfile.workspace?.members;
  if (!members || typeof members !== 'object') return mismatches;

  const normalizedRange = expectedLockfileRange(targetVersion);
  const caretRange = `^${targetVersion}`;

  for (const [memberPath, memberConfig] of Object.entries(members)) {
    const deps = memberConfig?.dependencies;
    if (!Array.isArray(deps)) continue;
    for (const dep of deps) {
      if (typeof dep !== 'string') continue;
      const match = INTERNAL_SPECIFIER_REGEX.exec(dep);
      if (!match) continue;
      const pkg = match[1];
      const expectedNormalized = `jsr:@html-props/${pkg}@${normalizedRange}`;
      const expectedCaret = `jsr:@html-props/${pkg}@${caretRange}`;
      if (dep !== expectedNormalized && dep !== expectedCaret) {
        mismatches.push(
          `deno.lock: workspace.members["${memberPath}"] has "${dep}", expected "${expectedNormalized}"`,
        );
      }
    }
  }

  return mismatches;
}

function joinPath(rootDir: string, relativePath: string): string {
  const base = rootDir.endsWith('/') ? rootDir.slice(0, -1) : rootDir;
  return `${base}/${relativePath}`;
}

async function readJsonFile<T>(filePath: string): Promise<T> {
  const text = await Deno.readTextFile(filePath);
  return JSON.parse(text) as T;
}

async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  await Deno.writeTextFile(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

async function runDenoCommand(args: string[], cwd: string): Promise<void> {
  const command = new Deno.Command(Deno.execPath(), {
    args,
    cwd,
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const output = await command.output();
  if (!output.success) {
    throw new Error(`Command failed: deno ${args.join(' ')} (exit code ${output.code})`);
  }
}

export async function syncVersions(options: SyncOptions = {}): Promise<SyncResult> {
  const rootDir = options.rootDir ?? Deno.cwd();
  const rootManifestPath = joinPath(rootDir, 'deno.json');
  const rootManifest = await readJsonFile<DenoManifest>(rootManifestPath);

  const version = options.targetVersion ?? rootManifest.version;
  if (!version) {
    throw new Error('No target version provided and root deno.json does not declare a "version" field.');
  }
  if (!isValidSemver(version)) {
    throw new Error(
      `Invalid SemVer version "${version}". Expected MAJOR.MINOR.PATCH[-prerelease] without a leading "v".`,
    );
  }

  const updatedFiles: string[] = [];
  const mismatches: string[] = [];

  const targets: Array<{ relPath: string; updateVersion: boolean }> = [
    { relPath: 'deno.json', updateVersion: true },
    ...PUBLISHABLE_PACKAGES.map((pkg) => ({ relPath: `${pkg}/deno.json`, updateVersion: true })),
    ...CONSUMER_MANIFESTS.map((relPath) => ({ relPath, updateVersion: false })),
  ];

  for (const target of targets) {
    const absPath = joinPath(rootDir, target.relPath);
    const manifest = target.relPath === 'deno.json' ? rootManifest : await readJsonFile<DenoManifest>(absPath);
    const result = syncManifestObject(manifest, version, {
      updateVersion: target.updateVersion,
      path: target.relPath,
    });

    if (result.mismatches.length > 0) {
      mismatches.push(...result.mismatches);
    }

    if (result.changed && !options.checkOnly) {
      await writeJsonFile(absPath, manifest);
      updatedFiles.push(target.relPath);
    }
  }

  const lockfilePath = joinPath(rootDir, 'deno.lock');
  if (options.checkOnly) {
    try {
      const lockfile = await readJsonFile<LockfileData>(lockfilePath);
      mismatches.push(...checkLockfileInternalRanges(lockfile, version));
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) {
        throw error;
      }
      mismatches.push('deno.lock: file not found');
    }
  } else {
    if (updatedFiles.length > 0 && !options.skipFmt) {
      await runDenoCommand(['fmt', ...updatedFiles], rootDir);
    }
    if (!options.skipLock) {
      await runDenoCommand(['install', '--lock=deno.lock', '--frozen=false'], rootDir);
      updatedFiles.push('deno.lock');
    }
  }

  return { version, updatedFiles, mismatches };
}

export function parseCliArgs(args: string[]): {
  targetVersion?: string;
  checkOnly: boolean;
  skipLock: boolean;
  help: boolean;
} {
  let targetVersion: string | undefined;
  let checkOnly = false;
  let skipLock = false;
  let help = false;

  for (const arg of args) {
    if (arg === '--check') {
      checkOnly = true;
    } else if (arg === '--skip-lock') {
      skipLock = true;
    } else if (arg === '-h' || arg === '--help') {
      help = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!targetVersion) {
      targetVersion = arg;
    } else {
      throw new Error(`Unexpected positional argument: ${arg}`);
    }
  }

  return { targetVersion, checkOnly, skipLock, help };
}

function printUsage(): void {
  console.info(`Usage: deno task version:sync [options] [version]

Synchronize root deno.json, all 6 @html-props/* packages, template/app manifests, and deno.lock.

Arguments:
  version       Optional SemVer version (e.g. 1.0.0 or 1.0.0-rc.1). Defaults to root deno.json version.

Options:
  --check       Verify that all manifests and deno.lock are synchronized without modifying files.
  --skip-lock   Skip regenerating deno.lock.
  -h, --help    Show this help message.`);
}

if (import.meta.main) {
  try {
    const parsed = parseCliArgs(Deno.args);
    if (parsed.help) {
      printUsage();
      Deno.exit(0);
    }

    const result = await syncVersions({
      targetVersion: parsed.targetVersion,
      checkOnly: parsed.checkOnly,
      skipLock: parsed.skipLock,
    });

    if (parsed.checkOnly) {
      if (result.mismatches.length > 0) {
        console.error(`Version sync check failed (expected ${result.version}):`);
        for (const mismatch of result.mismatches) {
          console.error(`  - ${mismatch}`);
        }
        Deno.exit(1);
      }
      console.info(`All packages, internal ranges, template, and deno.lock are synchronized at ${result.version}.`);
      Deno.exit(0);
    }

    if (result.updatedFiles.length === 0) {
      console.info(`Already synchronized at ${result.version}.`);
    } else {
      console.info(`Synchronized monorepo to ${result.version}:`);
      for (const file of result.updatedFiles) {
        console.info(`  - ${file}`);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}`);
    Deno.exit(1);
  }
}
