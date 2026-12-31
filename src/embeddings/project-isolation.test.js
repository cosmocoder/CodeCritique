import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseManager } from './database.js';
import { FileProcessor } from './file-processor.js';

describe('project isolation in a shared database', () => {
  const files = ['keep.js', 'shared.js', 'README.md'];
  let directory;
  let database;

  const indexProject = (project, names) =>
    new FileProcessor({
      databaseManager: database,
      modelManager: {
        embeddingDimensions: 384,
        initialize: async () => ({}),
        calculateEmbedding: async () => createMockEmbedding(),
        calculateEmbeddingBatch: async (texts) => texts.map(() => createMockEmbedding()),
      },
    }).processBatchEmbeddings(
      names.map((name) => join(directory, project, name)),
      { baseDir: join(directory, project), runMode: 'full', respectGitignore: false }
    );

  const readRows = async (project) => {
    const rows = [];
    for (const tableName of [database.fileEmbeddingsTable, database.documentChunkTable]) {
      const table = await database.getTable(tableName);
      rows.push(
        ...(await table
          .query()
          .where(`project_path = '${join(directory, project)}'`)
          .toArray())
      );
    }
    return rows.map((row) => `${row.id} ${row.content_hash}`).sort();
  };

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'test-')));
    database = new DatabaseManager({ dbPath: join(directory, 'db') });
    await database.getDB();

    for (const project of ['a', 'b']) {
      await mkdir(join(directory, project));
      await writeFile(join(directory, project, 'keep.js'), 'export const keep = 1;');
      await writeFile(join(directory, project, 'shared.js'), 'export const shared = 1;');
      await writeFile(join(directory, project, 'README.md'), `# Guide\n\n## Usage\n\nText of project ${project}.`);
      await indexProject(project, files);
    }
  });

  afterEach(async () => {
    await database.cleanup();
    await rm(directory, { recursive: true, force: true });
  });

  it.each([
    ['prunes removed files', () => indexProject('a', ['keep.js'])],
    [
      'replaces a changed file',
      async () => {
        await writeFile(join(directory, 'a', 'shared.js'), 'export const shared = 2;');
        await indexProject('a', files);
      },
    ],
    ['clears its embeddings', () => database.clearProjectEmbeddings(join(directory, 'a'))],
  ])('should keep the rows of other projects when a project %s', async (_, changeProjectA) => {
    const [rowsOfA, rowsOfB] = [await readRows('a'), await readRows('b')];
    expect(rowsOfB.length).toBeGreaterThan(files.length);

    await changeProjectA();

    expect(await readRows('a')).not.toEqual(rowsOfA);
    expect(await readRows('b')).toEqual(rowsOfB);
  });
});
