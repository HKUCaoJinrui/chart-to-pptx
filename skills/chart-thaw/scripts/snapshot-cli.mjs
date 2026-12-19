import { readFileSync } from 'node:fs';
import { snapshotFrom } from './cells.mjs';
import { presentation } from './office.mjs';

try {
  const { tree, meta, tables, preferCells, includeReport } = JSON.parse(readFileSync(0, 'utf8'));
  const snapshot = snapshotFrom(tree, meta, tables, preferCells, includeReport);
  delete snapshot.cellAlternative;
  delete snapshot.locations;
  process.stdout.write(
    JSON.stringify({
      ...snapshot,
      donor: Buffer.from(presentation(snapshot.spec)).toString('base64'),
    })
  );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
