import { createRecordStore, type ReadContext, type StoredDocument } from './workspaceRecordStore';

// Limit each manually requested download. This is an application-side ceiling,
// not a claim about Google's total billable read units.
export const MAX_DOCUMENT_ATTEMPTS = 1400;
export const MAX_ESTIMATED_PAYLOAD_UNITS = 4500;

export async function readOnlyCloudBackup(uid: string, get: ReadContext['get'], isStillAuthorized: () => boolean) {
  let count = 0, estimatedPayloadUnits = 0, firstError: unknown;
  const quotaGuardError = () => Object.assign(
    new Error('A busca parou no limite de segurança. Nenhum dado foi substituído.'),
    { code: 'backup-safety-limit' },
  );
  const boundedGet = async (id: string): Promise<StoredDocument | null> => {
    if (firstError) throw firstError;
    if (!isStillAuthorized()) throw new Error('A sessão original mudou. A consulta foi interrompida.');
    if (count >= MAX_DOCUMENT_ATTEMPTS || estimatedPayloadUnits >= MAX_ESTIMATED_PAYLOAD_UNITS) {
      firstError = quotaGuardError(); throw firstError;
    }
    count++;
    try {
      const result = await get(id);
      estimatedPayloadUnits += Math.max(1, Math.ceil(new TextEncoder().encode(JSON.stringify(result?.data ?? null)).byteLength / 4096));
      if (estimatedPayloadUnits > MAX_ESTIMATED_PAYLOAD_UNITS) { firstError = quotaGuardError(); throw firstError; }
      return result;
    } catch (error) { firstError ||= error; throw firstError; }
  };
  // The backup protocol resolves the current manifest and checks record digests.
  // No export can silently fall back to an old revision after a failure.
  const result = await createRecordStore({
    get: boundedGet,
    transaction: async () => { throw new Error('Exportação permite somente leitura.'); },
  }, uid).read();
  if (!isStillAuthorized()) throw new Error('A sessão original mudou. O arquivo não foi liberado.');
  if (!result) return null;
  const d = result.data;
  if (!d || !Array.isArray(d.materials) || !Array.isArray(d.products) || !Array.isArray(d.sales) || !d.settings ||
      (d.userId && d.userId !== uid)) throw new Error('O backup atual não pôde ser validado. Nenhum arquivo foi liberado.');
  return d;
}
