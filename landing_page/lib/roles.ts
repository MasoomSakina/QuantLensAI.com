// Shared role / proof-upload / date helpers for the 3 client roles.
// profiles.client_type: 'viewer' = Visitor, 'first_time_investor' =
// First-Time Investor (admin sets this from Visitor), 'investor' = Investor.
// Admin (profiles.role = 'admin') is separate and unchanged.

export type ClientType = 'viewer' | 'first_time_investor' | 'investor';

export const CLIENT_TYPE_LABELS: Record<ClientType, string> = {
  viewer: 'Visitor',
  first_time_investor: 'First-Time Investor',
  investor: 'Investor',
};

export function normalizeClientType(raw: unknown): ClientType {
  if (raw === 'investor') return 'investor';
  if (raw === 'first_time_investor') return 'first_time_investor';
  return 'viewer';
}

export const MIN_BASELINE_INVESTMENT_USD = 1000;
export const INVESTMENT_LOCK_MONTHS = 12;
export const PROOF_BUCKET = 'capital-proofs';
export const PROOF_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const PROOF_ACCEPT = '.png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf';

const PROOF_TYPES: Record<string, string[]> = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'application/pdf': ['pdf'],
};

/** Returns an error message, or null when the proof file is acceptable. */
export function validateProofFile(file: File): string | null {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const allowedExts = PROOF_TYPES[file.type];
  const extOk = ['png', 'jpg', 'jpeg', 'pdf'].includes(ext);
  if (!extOk || (file.type && !allowedExts)) {
    return 'Proof file must be PNG, JPG, or PDF only.';
  }
  if (file.size <= 0) return 'Proof file is empty. Please choose the file again.';
  if (file.size > PROOF_MAX_BYTES) return 'Proof file is too large. Maximum size is 10 MB.';
  return null;
}

export interface ProofUploadResult {
  proof_file_path: string;
  proof_file_name: string;
  proof_content_type: string;
  proof_file_size: number;
}

/**
 * Uploads a proof file to the private capital-proofs bucket under the
 * owner's folder. Throws with a simple message on failure (for example when
 * the migration that creates the bucket has not been run yet).
 */
export async function uploadProofFile(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  userId: string,
  file: File
): Promise<ProofUploadResult> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'proof';
  const path = `${userId}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage.from(PROOF_BUCKET).upload(path, file, {
    contentType: file.type || undefined,
    upsert: false,
  });
  if (error) {
    throw new Error(
      `Proof upload failed: ${error.message}. If this is the first time, the Supabase migration (capital-proofs bucket) may still need to be run.`
    );
  }
  return {
    proof_file_path: path,
    proof_file_name: file.name,
    proof_content_type: file.type || '',
    proof_file_size: file.size,
  };
}

export function todayIsoUTC(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Money received today is added to the account from the 1st of next month. */
export function effectiveDateNextMonthFirst(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
    .toISOString()
    .slice(0, 10);
}

export function addMonthsIso(iso: string, months: number): string {
  const m = String(iso || '').match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1 + months;
  const d = Number(m[3]);
  const targetYear = y + Math.floor(mo / 12);
  const targetMonth = ((mo % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(d, maxDay)))
    .toISOString()
    .slice(0, 10);
}

export function formatDisplayDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = String(iso).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export const EFFECTIVE_DATE_NOTE =
  'Your investment will come into our fund today, but it will be added to your account from the 1st date of next month.';

export const REQUEST_RECEIVED_NOTE =
  'Your request has been received. After viewing your request, admin will approve or reject it.';
