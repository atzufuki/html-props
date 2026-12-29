import { assertEquals, assertRejects } from '@std/assert';
import {
  checkLockfileInternalRanges,
  expectedLockfileRange,
  isValidSemver,
  parseCliArgs,
  rewriteInternalSpecifier,
  syncManifestObject,
  syncVersions,
} from './sync-versions.ts';

Deno.test('isValidSemver accepts valid SemVer and rejects invalid strings', () => {
  assertEquals(isValidSemver('1.0.0'), true);
  assertEquals(isValidSemver('1.0.0-beta.12'), true);
  assertEquals(isValidSemver('1.0.0-rc.1'), true);
  assertEquals(isValidSemver('2.3.4-alpha.0'), true);

  assertEquals(isValidSemver('v1.0.0'), false);
  assertEquals(isValidSemver('1.0'), false);
  assertEquals(isValidSemver('01.0.0'), false);
  assertEquals(isValidSemver('1.0.0+build.1'), false);
  assertEquals(isValidSemver('1.0.0-'), false);
  assertEquals(isValidSemver(''), false);
});

Deno.test('rewriteInternalSpecifier rewrites only @html-props/* JSR specifiers', () => {
  assertEquals(
    rewriteInternalSpecifier('jsr:@html-props/core@^1.0.0-beta.8', '1.0.0'),
    'jsr:@html-props/core@^1.0.0',
  );
  assertEquals(
    rewriteInternalSpecifier('jsr:@html-props/signals@1.0.0-beta.2', '1.2.3'),
    'jsr:@html-props/signals@^1.2.3',
  );
  assertEquals(
    rewriteInternalSpecifier('jsr:@std/http@^1.0.20', '1.0.0'),
    'jsr:@std/http@^1.0.20',
  );
  assertEquals(
    rewriteInternalSpecifier('npm:marked@^17.0.1', '1.0.0'),
    'npm:marked@^17.0.1',
  );
  assertEquals(
    rewriteInternalSpecifier('./jsx-runtime.ts', '1.0.0'),
    './jsx-runtime.ts',
  );
});

Deno.test('expectedLockfileRange matches Deno lockfile v5 canonical ranges', () => {
  assertEquals(expectedLockfileRange('1.0.0'), '1');
  assertEquals(expectedLockfileRange('2.0.0'), '2');
  assertEquals(expectedLockfileRange('0.25.0'), '0.25');
  assertEquals(expectedLockfileRange('1.2.0'), '^1.2.0');
  assertEquals(expectedLockfileRange('1.2.3'), '^1.2.3');
  assertEquals(expectedLockfileRange('1.0.0-beta.12'), '^1.0.0-beta.12');
  assertEquals(expectedLockfileRange('1.0.0-rc.1'), '^1.0.0-rc.1');
});

Deno.test('syncManifestObject updates version and internal imports while preserving external imports', () => {
  const manifest = {
    name: '@html-props/layout',
    version: '1.0.0-beta.12',
    imports: {
      '@html-props/core': 'jsr:@html-props/core@^1.0.0-beta.8',
      '@html-props/built-ins': 'jsr:@html-props/built-ins@^1.0.0-beta.9',
      '@std/http': 'jsr:@std/http@^1.0.20',
    },
  };

  const result = syncManifestObject(manifest, '1.0.0', {
    updateVersion: true,
    path: 'src/layout/deno.json',
  });

  assertEquals(result.changed, true);
  assertEquals(result.mismatches.length, 3);
  assertEquals(manifest.version, '1.0.0');
  assertEquals(manifest.imports['@html-props/core'], 'jsr:@html-props/core@^1.0.0');
  assertEquals(manifest.imports['@html-props/built-ins'], 'jsr:@html-props/built-ins@^1.0.0');
  assertEquals(manifest.imports['@std/http'], 'jsr:@std/http@^1.0.20');
});

Deno.test('checkLockfileInternalRanges accepts Deno canonical shorthand and detects drift', () => {
  const syncedMajor = {
    workspace: {
      members: {
        'src/core': { dependencies: ['jsr:@html-props/signals@1'] },
        'src/built-ins': { dependencies: ['jsr:@html-props/core@1'] },
      },
    },
  };
  assertEquals(checkLockfileInternalRanges(syncedMajor, '1.0.0'), []);

  const drifted = {
    workspace: {
      members: {
        'src/core': { dependencies: ['jsr:@html-props/signals@^1.0.0-beta.2'] },
      },
    },
  };
  assertEquals(checkLockfileInternalRanges(drifted, '1.0.0').length, 1);
});

Deno.test('parseCliArgs parses flags and positional version', () => {
  assertEquals(parseCliArgs([]), {
    targetVersion: undefined,
    checkOnly: false,
    skipLock: false,
    help: false,
  });
  assertEquals(parseCliArgs(['--check', '1.0.0']), {
    targetVersion: '1.0.0',
    checkOnly: true,
    skipLock: false,
    help: false,
  });
  assertEquals(parseCliArgs(['1.0.0-rc.1', '--skip-lock']), {
    targetVersion: '1.0.0-rc.1',
    checkOnly: false,
    skipLock: true,
    help: false,
  });
});

Deno.test('syncVersions updates a temporary monorepo fixture and verifies --check mode', async () => {
  const tempDir = await Deno.makeTempDir();
  try {
    const files: Record<string, unknown> = {
      'deno.json': { version: '1.0.0-beta.12' },
      'src/signals/deno.json': { name: '@html-props/signals', version: '1.0.0-beta.2' },
      'src/jsx/deno.json': { name: '@html-props/jsx', version: '1.0.0-beta.2' },
      'src/core/deno.json': {
        name: '@html-props/core',
        version: '1.0.0-beta.8',
        imports: { '@html-props/signals': 'jsr:@html-props/signals@^1.0.0-beta.2' },
      },
      'src/built-ins/deno.json': {
        name: '@html-props/built-ins',
        version: '1.0.0-beta.9',
        imports: { '@html-props/core': 'jsr:@html-props/core@^1.0.0-beta.8' },
      },
      'src/create/deno.json': { name: '@html-props/create', version: '1.0.0-beta.5' },
      'src/layout/deno.json': {
        name: '@html-props/layout',
        version: '1.0.0-beta.12',
        imports: {
          '@html-props/core': 'jsr:@html-props/core@^1.0.0-beta.8',
          '@html-props/built-ins': 'jsr:@html-props/built-ins@^1.0.0-beta.9',
          '@html-props/signals': 'jsr:@html-props/signals@^1.0.0-beta.2',
        },
      },
      'src/create/template/deno.json': {
        imports: {
          '@html-props/core': 'jsr:@html-props/core@^1.0.0-beta.8',
          '@html-props/signals': 'jsr:@html-props/signals@^1.0.0-beta.2',
          '@html-props/built-ins': 'jsr:@html-props/built-ins@^1.0.0-beta.9',
          '@html-props/layout': 'jsr:@html-props/layout@^1.0.0-beta.12',
          '@std/http': 'jsr:@std/http@^1.0.20',
        },
      },
      'src/landing/deno.json': {
        imports: {
          '@html-props/core': 'jsr:@html-props/core@^1.0.0-beta.8',
          '@html-props/signals': 'jsr:@html-props/signals@^1.0.0-beta.2',
          '@html-props/built-ins': 'jsr:@html-props/built-ins@^1.0.0-beta.9',
          '@html-props/layout': 'jsr:@html-props/layout@^1.0.0-beta.12',
          marked: 'npm:marked@^17.0.1',
        },
      },
      'deno.lock': {
        version: '5',
        workspace: {
          members: {
            'src/core': { dependencies: ['jsr:@html-props/signals@1'] },
            'src/built-ins': { dependencies: ['jsr:@html-props/core@1'] },
          },
        },
      },
    };

    for (const [relPath, content] of Object.entries(files)) {
      const fullPath = `${tempDir}/${relPath}`;
      const dir = fullPath.slice(0, fullPath.lastIndexOf('/'));
      await Deno.mkdir(dir, { recursive: true });
      await Deno.writeTextFile(fullPath, `${JSON.stringify(content, null, 2)}\n`);
    }

    const beforeCheck = await syncVersions({
      rootDir: tempDir,
      targetVersion: '1.0.0',
      checkOnly: true,
    });
    assertEquals(beforeCheck.mismatches.length > 0, true);

    const syncRes = await syncVersions({
      rootDir: tempDir,
      targetVersion: '1.0.0',
      skipLock: true,
      skipFmt: true,
    });
    assertEquals(syncRes.version, '1.0.0');
    assertEquals(syncRes.updatedFiles.length, 9);

    const afterCheck = await syncVersions({
      rootDir: tempDir,
      targetVersion: '1.0.0',
      checkOnly: true,
    });
    assertEquals(afterCheck.mismatches, []);

    const templateJson = JSON.parse(await Deno.readTextFile(`${tempDir}/src/create/template/deno.json`));
    assertEquals(templateJson.imports['@html-props/layout'], 'jsr:@html-props/layout@^1.0.0');
    assertEquals(templateJson.imports['@std/http'], 'jsr:@std/http@^1.0.20');

    await assertRejects(
      () => syncVersions({ rootDir: tempDir, targetVersion: 'v1.0.0', skipLock: true }),
      Error,
      'Invalid SemVer',
    );
  } finally {
    await Deno.remove(tempDir, { recursive: true });
  }
});
