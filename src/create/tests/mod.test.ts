import { assertEquals, assertNotEquals, assertStringIncludes } from '@std/assert';

const CREATE_MOD_URL = new URL('../mod.ts', import.meta.url);
const TEMPLATE_DIR_URL = new URL('../template/', import.meta.url);
const WORKSPACE_ROOT_URL = new URL('../../../', import.meta.url);

const EXPECTED_TEMPLATE_FILES = [
  'deno.json',
  'dev_server.ts',
  'hmr_client.ts',
  'public/html-props.svg',
  'public/index.html',
  'public/typescript.svg',
  'src/App.css',
  'src/App.ts',
  'src/index.css',
  'src/main.ts',
].sort();

function urlToPath(url: URL): string {
  // Handle Windows drive paths (/C:/...) and percent-encoded characters cleanly
  return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, '$1');
}

function joinPath(...parts: string[]): string {
  return parts
    .map((part, index) => {
      if (index === 0) return part.replace(/\/+$/, '');
      return part.replace(/^\/+|\/+$/g, '');
    })
    .filter((part) => part.length > 0)
    .join('/');
}

async function listFilesRelative(rootDir: string, prefix = ''): Promise<string[]> {
  const results: string[] = [];
  for await (const entry of Deno.readDir(rootDir)) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = joinPath(rootDir, entry.name);
    if (entry.isDirectory) {
      results.push(...await listFilesRelative(full, rel));
    } else if (entry.isFile) {
      results.push(rel);
    }
  }
  return results.sort();
}

async function runCreateCli(
  args: string[],
  cwd: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  const command = new Deno.Command(Deno.execPath(), {
    args: ['run', '--allow-read', '--allow-write', urlToPath(CREATE_MOD_URL), ...args],
    cwd,
    stdout: 'piped',
    stderr: 'piped',
  });
  const output = await command.output();
  const decoder = new TextDecoder();
  return {
    code: output.code,
    stdout: decoder.decode(output.stdout),
    stderr: decoder.decode(output.stderr),
  };
}

Deno.test('@html-props/create CLI: prints usage and exits non-zero when project name is missing', async () => {
  const tempDir = await Deno.makeTempDir({ prefix: 'html-props-create-noarg-' });
  try {
    const result = await runCreateCli([], tempDir);
    assertNotEquals(result.code, 0);
    assertEquals(result.code, 1);
    assertStringIncludes(result.stdout, 'Usage: create-html-props <project-name>');
    assertEquals(await listFilesRelative(tempDir), []);
  } finally {
    await Deno.remove(tempDir, { recursive: true });
  }
});

Deno.test('@html-props/create CLI: --help and -h print usage and exit non-zero without creating files', async () => {
  const tempDir = await Deno.makeTempDir({ prefix: 'html-props-create-help-' });
  try {
    for (const flag of ['--help', '-h']) {
      const result = await runCreateCli([flag], tempDir);
      assertNotEquals(result.code, 0);
      assertEquals(result.code, 1);
      assertStringIncludes(result.stdout, 'Usage: create-html-props <project-name>');
      assertEquals(await listFilesRelative(tempDir), []);
    }
  } finally {
    await Deno.remove(tempDir, { recursive: true });
  }
});

Deno.test('@html-props/create CLI: scaffolds all template files with matching contents', async () => {
  const tempDir = await Deno.makeTempDir({ prefix: 'html-props-create-scaffold-' });
  try {
    const projectName = 'my-demo-app';
    const result = await runCreateCli([projectName], tempDir);

    assertEquals(result.code, 0, `CLI failed.\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
    assertStringIncludes(result.stdout, 'Project created in');
    assertStringIncludes(result.stdout, `cd ${projectName}`);
    assertStringIncludes(result.stdout, 'deno task dev');

    const templateDirPath = urlToPath(TEMPLATE_DIR_URL);
    const actualTemplateDirFiles = await listFilesRelative(templateDirPath);
    assertEquals(actualTemplateDirFiles, EXPECTED_TEMPLATE_FILES);

    const projectDir = joinPath(tempDir, projectName);
    const scaffoldedFiles = await listFilesRelative(projectDir);
    assertEquals(scaffoldedFiles, EXPECTED_TEMPLATE_FILES);

    for (const relPath of EXPECTED_TEMPLATE_FILES) {
      const expectedBytes = await Deno.readFile(joinPath(templateDirPath, relPath));
      const actualBytes = await Deno.readFile(joinPath(projectDir, relPath));
      assertEquals(actualBytes, expectedBytes, `Mismatch in scaffolded file: ${relPath}`);
    }

    const generatedDenoJson = JSON.parse(await Deno.readTextFile(joinPath(projectDir, 'deno.json')));
    assertEquals(typeof generatedDenoJson.tasks?.dev, 'string');
    assertEquals(typeof generatedDenoJson.tasks?.bundle, 'string');
    assertEquals(typeof generatedDenoJson.imports?.['@html-props/core'], 'string');
    assertEquals(typeof generatedDenoJson.imports?.['@html-props/signals'], 'string');
    assertEquals(typeof generatedDenoJson.imports?.['@html-props/built-ins'], 'string');
    assertEquals(typeof generatedDenoJson.imports?.['@html-props/layout'], 'string');
  } finally {
    await Deno.remove(tempDir, { recursive: true });
  }
});

Deno.test('@html-props/create CLI: scaffolded project passes deno check with local workspace imports', async () => {
  const tempDir = await Deno.makeTempDir({ prefix: 'html-props-create-check-' });
  try {
    const projectName = 'typecheck-app';
    const cliResult = await runCreateCli([projectName], tempDir);
    assertEquals(cliResult.code, 0, `CLI failed.\nstdout:\n${cliResult.stdout}\nstderr:\n${cliResult.stderr}`);

    const projectDir = joinPath(tempDir, projectName);
    const generatedConfig = JSON.parse(await Deno.readTextFile(joinPath(projectDir, 'deno.json')));

    // Preserve the generated compilerOptions while mapping @html-props/* to the local workspace
    // so the test does not depend on already-published JSR versions.
    const localCheckConfig = {
      compilerOptions: generatedConfig.compilerOptions,
      imports: {
        '@html-props/core': new URL('src/core/mod.ts', WORKSPACE_ROOT_URL).href,
        '@html-props/signals': new URL('src/signals/mod.ts', WORKSPACE_ROOT_URL).href,
        '@html-props/built-ins': new URL('src/built-ins/mod.ts', WORKSPACE_ROOT_URL).href,
        '@html-props/layout': new URL('src/layout/mod.ts', WORKSPACE_ROOT_URL).href,
      },
    };
    const localConfigPath = joinPath(projectDir, 'deno.local-check.json');
    await Deno.writeTextFile(localConfigPath, JSON.stringify(localCheckConfig, null, 2));

    const checkCommand = new Deno.Command(Deno.execPath(), {
      args: [
        'check',
        '--no-lock',
        '--no-remote',
        '--config',
        localConfigPath,
        'src/main.ts',
        'dev_server.ts',
        'hmr_client.ts',
      ],
      cwd: projectDir,
      stdout: 'piped',
      stderr: 'piped',
    });
    const checkOutput = await checkCommand.output();
    const decoder = new TextDecoder();
    const stdout = decoder.decode(checkOutput.stdout);
    const stderr = decoder.decode(checkOutput.stderr);

    assertEquals(
      checkOutput.code,
      0,
      `Generated project failed deno check.\nstdout:\n${stdout}\nstderr:\n${stderr}`,
    );
  } finally {
    await Deno.remove(tempDir, { recursive: true });
  }
});
