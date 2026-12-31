import type { PoolClient } from 'pg';
import type {
  ListingKind,
  VerificationCheckDetail,
  VerificationCheckResult,
  VerificationCheckStatus,
} from '../../../shared/types.ts';
import { env } from '../config/env.ts';
import { query } from '../db/pool.ts';

const SUSPICIOUS_DOC_RE = /^(test|fake|dummy|sample|na|n\/a|none|null|0+|1234+|abcd+|xxxx+)$/i;

// Andhra Pradesh cities & district headquarters supported by DirectEstate
const AP_CITIES = new Set([
  'visakhapatnam',
  'vizag',
  'vijayawada',
  'guntur',
  'tirupati',
  'nellore',
  'kurnool',
  'rajahmundry',
  'rajamahendravaram',
  'kakinada',
  'kadapa',
  'cuddapah',
  'anantapur',
  'ananthapuramu',
  'ongole',
  'eluru',
  'vizianagaram',
  'srikakulam',
  'chittoor',
  'amaravati',
  'machilipatnam',
  'bhimavaram',
  'tenali',
  'nandyal',
  'hindupur',
  'proddatur',
  'adoni',
  'madanapalle',
  'anakapalli',
  'parvathipuram',
  'bapatla',
  'palnadu',
  'narasaraopet',
  'amalapuram',
  'gudivada',
  'tuni',
  'tanuku',
  'tadepalligudem',
  'srikalahasti',
  'gudur',
]);

function isValidDocumentFormat(docNum: string): boolean {
  const trimmed = docNum.trim();
  if (trimmed.length < 6) return false;
  if (SUSPICIOUS_DOC_RE.test(trimmed)) return false;
  if (/^(.)\1{4,}$/.test(trimmed)) return false;
  return /[A-Za-z0-9]/.test(trimmed);
}

function isAndhraPradeshCity(city: string | undefined): boolean {
  if (!city) return true;
  const normalized = city.trim().toLowerCase();
  if (!normalized) return true;
  return AP_CITIES.has(normalized);
}

async function runExternalRegistryLookup(params: {
  listingKind: ListingKind;
  documentNumber: string;
  city?: string;
}): Promise<{ detail: VerificationCheckDetail; raw: Record<string, unknown> } | null> {
  if (
    env.verificationProvider !== 'http_api' ||
    !env.verificationApiUrl ||
    !env.verificationApiKey
  ) {
    return null;
  }
  try {
    const res = await fetch(env.verificationApiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.verificationApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        state: 'AP',
        listingKind: params.listingKind,
        documentNumber: params.documentNumber,
        city: params.city ?? null,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      verified?: boolean;
      status?: string;
      message?: string;
    };
    const passed = res.ok && (body.verified === true || body.status === 'verified');
    return {
      detail: {
        code: 'external_registry_api',
        label: 'External AP Registry API',
        passed,
        detail:
          body.message ||
          (passed
            ? 'Document verified via configured external registry API.'
            : `Registry API returned HTTP ${res.status} (manual admin check required).`),
      },
      raw: { httpStatus: res.status, response: body },
    };
  } catch (err) {
    return {
      detail: {
        code: 'external_registry_api',
        label: 'External AP Registry API',
        passed: false,
        detail: `External lookup failed (${err instanceof Error ? err.message : 'network error'}). Verify manually on MeeBhoomi / IGRS AP.`,
      },
      raw: { error: err instanceof Error ? err.message : String(err) },
    };
  }
}

export async function runAutomatedVerificationCheck(
  params: {
    listingKind: ListingKind;
    listingId: string;
    ownerId: string;
    documentNumber: string;
    ownershipProofRef: string;
    addressProofRef: string;
    noBrokerAttestation: boolean;
    city?: string;
  },
  client?: PoolClient,
): Promise<VerificationCheckResult> {
  const runQuery = async <T extends Record<string, unknown>>(
    sql: string,
    values: unknown[],
  ) => (client ? client.query<T>(sql, values) : query<T>(sql, values));

  const checks: VerificationCheckDetail[] = [];
  let score = 0;
  let hardFail = false;

  // 1. Document number format check (20 pts)
  const docFormatOk = isValidDocumentFormat(params.documentNumber);
  if (docFormatOk) {
    score += 20;
    checks.push({
      code: 'document_format',
      label: 'Document number format',
      passed: true,
      detail: 'Matches expected length and non-placeholder format.',
    });
  } else {
    hardFail = true;
    checks.push({
      code: 'document_format',
      label: 'Document number format',
      passed: false,
      detail: 'Document number looks too short or uses a placeholder pattern.',
    });
  }

  // 2. Duplicate document check across sales & rentals (25 pts)
  const normalizedDoc = params.documentNumber.trim().toLowerCase();
  const [dupSales, dupRentals] = await Promise.all([
    runQuery<{ id: string; owner_id: string }>(
      `SELECT id, owner_id FROM property_sales WHERE LOWER(TRIM(document_number)) = $1 AND id <> $2`,
      [normalizedDoc, params.listingId],
    ),
    runQuery<{ id: string; owner_id: string }>(
      `SELECT id, owner_id FROM rental_listings WHERE LOWER(TRIM(document_number)) = $1 AND id <> $2`,
      [normalizedDoc, params.listingId],
    ),
  ]);
  const duplicates = [...dupSales.rows, ...dupRentals.rows];
  const otherOwnerDup = duplicates.some((d) => d.owner_id !== params.ownerId);

  if (duplicates.length === 0) {
    score += 25;
    checks.push({
      code: 'duplicate_document',
      label: 'Duplicate document check',
      passed: true,
      detail: 'No other listing uses this document number.',
    });
  } else if (otherOwnerDup) {
    hardFail = true;
    checks.push({
      code: 'duplicate_document',
      label: 'Duplicate document check',
      passed: false,
      detail: 'Possible fake/duplicate: another owner already submitted this document number.',
    });
  } else {
    score += 10;
    checks.push({
      code: 'duplicate_document',
      label: 'Duplicate document check',
      passed: false,
      detail: 'Another listing on your own account uses this same document number.',
    });
  }

  // 3. No-broker attestation check (15 pts)
  if (params.noBrokerAttestation) {
    score += 15;
    checks.push({
      code: 'no_broker_attestation',
      label: 'Owner-only attestation',
      passed: true,
      detail: 'Owner confirmed direct ownership with zero broker involvement.',
    });
  } else {
    hardFail = true;
    checks.push({
      code: 'no_broker_attestation',
      label: 'Owner-only attestation',
      passed: false,
      detail: 'Owner attestation is missing.',
    });
  }

  // 4. Uploaded private proof files check (20 pts)
  const mediaRes = await runQuery<{ media_type: string }>(
    `SELECT media_type FROM listing_media WHERE listing_kind = $1::listing_kind AND listing_id = $2`,
    [params.listingKind, params.listingId],
  );
  const hasOwnershipFile = mediaRes.rows.some((m) => m.media_type === 'ownership_proof');
  const hasAddressFile = mediaRes.rows.some((m) => m.media_type === 'address_proof');

  if (hasOwnershipFile && hasAddressFile) {
    score += 20;
    checks.push({
      code: 'proof_documents_uploaded',
      label: 'Uploaded proof documents',
      passed: true,
      detail: 'Both ownership proof and address proof files are securely uploaded.',
    });
  } else if (hasOwnershipFile || hasAddressFile) {
    score += 10;
    checks.push({
      code: 'proof_documents_uploaded',
      label: 'Uploaded proof documents',
      passed: false,
      detail: hasOwnershipFile
        ? 'Ownership proof uploaded, but address proof file is missing.'
        : 'Address proof uploaded, but ownership proof file is missing.',
    });
  } else {
    checks.push({
      code: 'proof_documents_uploaded',
      label: 'Uploaded proof documents',
      passed: false,
      detail: 'Only text references provided. Upload deed/tax/bill files for faster approval.',
    });
  }

  // 5. Proof reference cross-check (10 pts)
  if (params.ownershipProofRef.trim().length >= 5 && params.addressProofRef.trim().length >= 5) {
    score += 10;
    checks.push({
      code: 'proof_refs_present',
      label: 'Reference ID cross-check',
      passed: true,
      detail: 'Ownership and address proof reference IDs are present.',
    });
  } else {
    checks.push({
      code: 'proof_refs_present',
      label: 'Reference ID cross-check',
      passed: false,
      detail: 'One or more proof reference IDs are short.',
    });
  }

  // 6. Andhra Pradesh region check (10 pts)
  const inAP = isAndhraPradeshCity(params.city);
  if (inAP) {
    score += 10;
    checks.push({
      code: 'ap_region_check',
      label: 'Andhra Pradesh region',
      passed: true,
      detail: params.city
        ? `${params.city} is a supported Andhra Pradesh location.`
        : 'Region check skipped (city not provided).',
    });
  } else {
    checks.push({
      code: 'ap_region_check',
      label: 'Andhra Pradesh region',
      passed: false,
      detail: `"${params.city}" is outside our Andhra Pradesh city list — verify manually before approving.`,
    });
  }

  // 7. Optional pluggable external AP registry API (runs only when env keys are configured)
  const external = await runExternalRegistryLookup({
    listingKind: params.listingKind,
    documentNumber: params.documentNumber,
    city: params.city,
  });
  if (external) {
    checks.push(external.detail);
  }

  const status: VerificationCheckStatus = hardFail
    ? 'failed'
    : score >= 85
      ? 'passed'
      : 'needs_review';

  const summary =
    status === 'passed'
      ? `Pre-check passed (${score}/100). Confirm on MeeBhoomi / IGRS AP and approve.`
      : status === 'failed'
        ? `Flagged (${score}/100): review document format or duplicate alert before approving.`
        : `Needs manual review (${score}/100): verify on MeeBhoomi / IGRS AP before going live.`;

  const inserted = await runQuery(
    `INSERT INTO verification_checks (
       listing_kind, listing_id, provider, status, score, summary, checks, raw_response
     ) VALUES ($1::listing_kind, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)
     RETURNING *`,
    [
      params.listingKind,
      params.listingId,
      env.verificationProvider,
      status,
      score,
      summary,
      JSON.stringify(checks),
      JSON.stringify({
        mode: env.verificationProvider,
        region: 'Andhra Pradesh',
        checkedAt: new Date().toISOString(),
        duplicateCount: duplicates.length,
        hasOwnershipFile,
        hasAddressFile,
        inAndhraPradesh: inAP,
        ...(external ? { externalApi: external.raw } : {}),
      }),
    ],
  );

  const row = inserted.rows[0];
  return {
    id: String(row.id),
    listingKind: row.listing_kind as ListingKind,
    listingId: String(row.listing_id),
    provider: String(row.provider),
    status: row.status as VerificationCheckStatus,
    score: Number(row.score),
    summary: String(row.summary),
    checks: (row.checks as VerificationCheckDetail[]) ?? [],
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}
