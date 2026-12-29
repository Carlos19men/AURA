import { open } from 'node:fs/promises';
import { buffer } from 'node:stream/consumers';
import { MAX_MARC_BYTES, previewFile, SibError } from './sib.js';

const usage = [
  'Uso: node dist/refcheck/catalog/preview.js <biblioId> <documentId> <archivo.marcxml>',
  'Indique el ID de la ficha del SIB y el ID del documento registrado en AURA.',
  'Revise las alertas y contraste la ficha antes de confirmar el PUT con draft.',
  'Para corregir una ficha existente use la versión vigente en expectedVersion.',
  'La vista previa es local. No realiza consultas de red ni guarda cambios.',
].join('\n');

async function run(args: string[]) {
  const [id, documentId, path] = args;
  if (id === '--help') {
    console.log(usage);
    return;
  }
  if (args.length !== 3 || !id || !documentId || !path) throw new SibError('SIB_ARGUMENTS');
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new SibError('SIB_FILE');
    if (stat.size > MAX_MARC_BYTES) throw new SibError('SIB_SIZE');
    // Inclusive end detects files that grow after stat() without an unbounded read.
    const bytes = await buffer(file.createReadStream({ end: MAX_MARC_BYTES, autoClose: false }));
    console.log(JSON.stringify(previewFile(bytes, id, documentId), null, 2));
  } finally {
    await file.close();
  }
}

run(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof SibError ? error.message : 'SIB_FILE');
  console.error(usage);
  process.exitCode = 1;
});
