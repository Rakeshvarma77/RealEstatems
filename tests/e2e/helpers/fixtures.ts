import assert from 'node:assert/strict';
import {
  apiRequest,
  apiUploadFile,
  readId,
  uniqueId,
  unwrapEntity,
  verifyListingAsAdmin,
  type ApiResponse,
  type CookieJar,
  type JsonRecord,
} from './client.ts';

export type PublicUserRole = 'buyer' | 'tenant' | 'owner';

export type ProofBundle = {
  documentNumber: string;
  ownershipProofType: string;
  ownershipProofRef: string;
  addressProofRef: string;
  noBrokerAttestation: boolean;
  secrets: string[];
};

export function buildUserPayload(
  role: PublicUserRole,
  overrides: JsonRecord = {},
): JsonRecord {
  const tag = uniqueId(role);
  const digits = String(Math.floor(10000000 + Math.random() * 89999999));
  return {
    fullName: `DirectEstate ${role} ${tag}`,
    email: `${tag}@directestate.test`,
    password: `Direct@${tag}9`,
    phone: `98${digits}`,
    role,
    city: 'Bengaluru',
    ...overrides,
  };
}

export function buildBrokerProbePayload(
  attemptedRole: string,
  overrides: JsonRecord = {},
): JsonRecord {
  const tag = uniqueId('probe');
  const digits = String(Math.floor(10000000 + Math.random() * 89999999));
  return {
    fullName: `Probe ${attemptedRole} ${tag}`,
    email: `${tag}@directestate.test`,
    password: `Probe@${tag}9`,
    phone: `97${digits}`,
    role: attemptedRole,
    city: 'Bengaluru',
    ...overrides,
  };
}

export function buildProofBundle(
  tagPrefix = 'PRF',
  proofType = 'sale_deed',
): ProofBundle {
  const tag = uniqueId(tagPrefix).toUpperCase();
  const documentNumber = `DOC-E2E-${tag}`;
  const ownershipProofRef = `OWN-E2E-${tag}`;
  const addressProofRef = `ADDR-E2E-${tag}`;
  return {
    documentNumber,
    ownershipProofType: proofType,
    ownershipProofRef,
    addressProofRef,
    noBrokerAttestation: true,
    secrets: [documentNumber, ownershipProofRef, addressProofRef],
  };
}

export function buildSalePayload(
  overrides: JsonRecord = {},
  proofs: ProofBundle = buildProofBundle('SALE', 'sale_deed'),
): { payload: JsonRecord; secrets: string[]; tag: string } {
  const tag = uniqueId('sale');
  const payload: JsonRecord = {
    title: `Direct Sale 2BHK ${tag}`,
    description: `Owner-direct verified apartment listing ${tag}`,
    city: 'Bengaluru',
    area: 'Whitefield',
    addressLine: `42 Palm Avenue, Whitefield, Bengaluru (${tag})`,
    latitude: 12.9698,
    longitude: 77.75,
    propertyType: '2BHK',
    propertyCategory: 'property',
    configuration: '2BHK',
    sizeSqft: 1200,
    askingPrice: 8400000,
    documentNumber: proofs.documentNumber,
    ownershipProofType: proofs.ownershipProofType,
    ownershipProofRef: proofs.ownershipProofRef,
    addressProofRef: proofs.addressProofRef,
    noBrokerAttestation: proofs.noBrokerAttestation,
    ...overrides,
  };
  const secrets = [
    String(payload.documentNumber ?? ''),
    String(payload.ownershipProofRef ?? ''),
    String(payload.addressProofRef ?? ''),
  ].filter((s) => s.length > 0);
  return { payload, secrets, tag };
}

export function buildLandSalePayload(
  overrides: JsonRecord = {},
): { payload: JsonRecord; secrets: string[]; tag: string } {
  const proofs = buildProofBundle('LAND', 'patta_khata');
  return buildSalePayload(
    {
      title: `Direct Residential Plot ${uniqueId('plot')}`,
      description: 'Clear-title owner-direct plot with patta/khata verification',
      city: 'Bengaluru',
      area: 'Devanahalli',
      propertyType: 'plot',
      propertyCategory: 'land',
      configuration: 'plot',
      sizeSqft: 2400,
      askingPrice: 6000000,
      latitude: 13.2473,
      longitude: 77.713,
      ...overrides,
    },
    proofs,
  );
}

export function buildRentalPayload(
  overrides: JsonRecord = {},
  proofs: ProofBundle = buildProofBundle('RENT', 'tax_receipt'),
): { payload: JsonRecord; secrets: string[]; tag: string } {
  const tag = uniqueId('rental');
  const payload: JsonRecord = {
    title: `Direct Student Flat ${tag}`,
    description: `Budget-friendly verified rental for bachelors/students ${tag}`,
    city: 'Bengaluru',
    area: 'Koramangala',
    addressLine: `18 Campus Lane, Koramangala, Bengaluru (${tag})`,
    nearbyHub: 'Christ University',
    latitude: 12.9352,
    longitude: 77.6245,
    roomCount: 2,
    sharingOption: 'shared_flat',
    rentBasis: 'per_room',
    maxOccupants: 4,
    monthlyRent: 24000,
    securityDeposit: 48000,
    utilitiesMonthly: 2000,
    messIncluded: false,
    messFeeMonthly: 0,
    genderPreference: 'any',
    bachelorAllowed: true,
    studentAllowed: true,
    furnishedStatus: 'semi_furnished',
    amenities: ['wifi', 'geyser', 'study_table'],
    documentNumber: proofs.documentNumber,
    ownershipProofType: proofs.ownershipProofType,
    ownershipProofRef: proofs.ownershipProofRef,
    addressProofRef: proofs.addressProofRef,
    noBrokerAttestation: proofs.noBrokerAttestation,
    ...overrides,
  };
  const secrets = [
    String(payload.documentNumber ?? ''),
    String(payload.ownershipProofRef ?? ''),
    String(payload.addressProofRef ?? ''),
  ].filter((s) => s.length > 0);
  return { payload, secrets, tag };
}

export function buildReferenceRatePayload(overrides: JsonRecord = {}): JsonRecord {
  const tag = uniqueId('rate');
  return {
    city: `E2ECity_${tag}`,
    area: `E2EArea_${tag}`,
    propertyCategory: 'residential',
    marketRatePerSqft: 8000,
    govtCircleRatePerSqft: 5000,
    sourceLabel: 'DirectEstate Seeded Market & State Circle Benchmark',
    effectiveDate: '2026-01-01',
    ...overrides,
  };
}

export function buildInquiryPayload(
  listingKind: 'sale' | 'rental',
  listingId: string,
  overrides: JsonRecord = {},
): JsonRecord {
  return {
    listingKind,
    listingId,
    inquiryType: 'inquiry',
    message: `Interested in verified ${listingKind} listing (${uniqueId('inq')})`,
    ...(listingKind === 'rental' ? { occupantCount: 1 } : {}),
    ...overrides,
  };
}

export function buildVisitRequestPayload(
  listingKind: 'sale' | 'rental',
  listingId: string,
  overrides: JsonRecord = {},
): JsonRecord {
  return {
    listingKind,
    listingId,
    inquiryType: 'visit_request',
    preferredVisitDate: '2027-02-15',
    preferredVisitSlot: '11:00-12:00',
    visitMode: 'in_person',
    message: `Requesting direct owner visit for ${listingKind} (${uniqueId('visit')})`,
    ...(listingKind === 'rental' ? { occupantCount: 1 } : {}),
    ...overrides,
  };
}

export async function createSaleListing(
  ownerToken: string,
  overrides: JsonRecord = {},
): Promise<{ id: string; entity: JsonRecord; secrets: string[]; payload: JsonRecord; tag: string }> {
  const { payload, secrets, tag } = buildSalePayload(overrides);
  const res = await apiRequest<JsonRecord>('POST', '/api/sales', {
    token: ownerToken,
    body: payload,
  });
  assert.equal(
    res.status,
    201,
    `Expected 201 creating sale listing, got ${res.status}: ${res.rawText}`,
  );
  const entity = unwrapEntity(res.data, ['sale', 'listing', 'data']);
  const id = readId(entity);
  return { id, entity, secrets, payload, tag };
}

export async function createAndApproveSale(
  ownerToken: string,
  adminToken: string,
  overrides: JsonRecord = {},
): Promise<{ id: string; entity: JsonRecord; secrets: string[]; payload: JsonRecord; tag: string }> {
  const created = await createSaleListing(ownerToken, overrides);
  const verifyRes = await verifyListingAsAdmin(adminToken, 'sale', created.id, 'approved', {
    adminNotes: 'E2E verified sale deed',
  });
  assert.equal(
    verifyRes.status,
    200,
    `Expected 200 approving sale ${created.id}, got ${verifyRes.status}: ${verifyRes.rawText}`,
  );
  const entity = unwrapEntity(verifyRes.data, ['sale', 'listing', 'data']);
  return { ...created, entity };
}

export async function createRentalListing(
  ownerToken: string,
  overrides: JsonRecord = {},
): Promise<{ id: string; entity: JsonRecord; secrets: string[]; payload: JsonRecord; tag: string }> {
  const { payload, secrets, tag } = buildRentalPayload(overrides);
  const res = await apiRequest<JsonRecord>('POST', '/api/rentals', {
    token: ownerToken,
    body: payload,
  });
  assert.equal(
    res.status,
    201,
    `Expected 201 creating rental listing, got ${res.status}: ${res.rawText}`,
  );
  const entity = unwrapEntity(res.data, ['rental', 'listing', 'data']);
  const id = readId(entity);
  return { id, entity, secrets, payload, tag };
}

export async function createAndApproveRental(
  ownerToken: string,
  adminToken: string,
  overrides: JsonRecord = {},
): Promise<{ id: string; entity: JsonRecord; secrets: string[]; payload: JsonRecord; tag: string }> {
  const created = await createRentalListing(ownerToken, overrides);
  const verifyRes = await verifyListingAsAdmin(adminToken, 'rental', created.id, 'approved', {
    adminNotes: 'E2E verified rental proofs',
  });
  assert.equal(
    verifyRes.status,
    200,
    `Expected 200 approving rental ${created.id}, got ${verifyRes.status}: ${verifyRes.rawText}`,
  );
  const entity = unwrapEntity(verifyRes.data, ['rental', 'listing', 'data']);
  return { ...created, entity };
}

// Minimal valid 1x1 PNG
const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

// Minimal valid 1x1 JPEG
const TINY_JPEG_BYTES = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
);

const TINY_PDF_TEXT = [
  '%PDF-1.4',
  '1 0 obj',
  '<< /Type /Catalog /Pages 2 0 R >>',
  'endobj',
  '2 0 obj',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  'endobj',
  '3 0 obj',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
  'endobj',
  'xref',
  '0 4',
  '0000000000 65535 f ',
  '0000000009 00000 n ',
  '0000000058 00000 n ',
  '0000000115 00000 n ',
  'trailer',
  '<< /Size 4 /Root 1 0 R >>',
  'startxref',
  '190',
  '%%EOF',
].join('\n');

export function createTinyPng(): Buffer {
  return Buffer.from(TINY_PNG_BYTES);
}

export function createTinyJpeg(): Buffer {
  return Buffer.from(TINY_JPEG_BYTES);
}

export function createTinyPdf(): Buffer {
  return Buffer.from(TINY_PDF_TEXT, 'utf8');
}

export function createInvalidHtml(): Buffer {
  return Buffer.from(
    '<!doctype html><html><body><script>alert("xss")</script></body></html>',
    'utf8',
  );
}

export function createInvalidSvg(): Buffer {
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    'utf8',
  );
}

export function createOversizedJpeg(sizeBytes = 10 * 1024 * 1024 + 4096): Buffer {
  const buf = Buffer.alloc(sizeBytes, 0);
  TINY_JPEG_BYTES.copy(buf, 0);
  return buf;
}

export type SupabaseFallbackOptions = {
  role?: PublicUserRole | string;
  includeContact?: boolean;
  email?: string;
  fullName?: string;
  providerId?: string;
  phone?: string;
  city?: string;
  accessToken?: string;
  isBroker?: boolean;
};

export function buildSupabaseFallbackBody(options: SupabaseFallbackOptions = {}): JsonRecord {
  const tag = uniqueId('gauth');
  const includeContact = options.includeContact ?? true;
  const digits = String(Math.floor(10000000 + Math.random() * 89999999));
  const body: JsonRecord = {
    accessToken: options.accessToken ?? `dev-google-token-${tag}`,
    devFallbackProfile: {
      email: options.email ?? `${tag}@directestate.test`,
      fullName: options.fullName ?? `Google User ${tag}`,
      providerId: options.providerId ?? `google-sub-${tag}`,
    },
  };
  if (options.role !== undefined) {
    body.role = options.role;
  }
  if (includeContact) {
    body.phone = options.phone ?? `98${digits}`;
    body.city = options.city ?? 'Bengaluru';
  } else {
    if (options.phone !== undefined) body.phone = options.phone;
    if (options.city !== undefined) body.city = options.city;
  }
  if (options.isBroker !== undefined) {
    body.isBroker = options.isBroker;
  }
  return body;
}

export async function uploadTestMedia(
  auth: { token?: string; cookies?: CookieJar },
  options: {
    mediaType: 'photo' | 'ownership_proof' | 'address_proof';
    kind?: 'png' | 'jpeg' | 'pdf';
    listingKind?: 'sale' | 'rental';
    listingId?: string;
    filename?: string;
  },
): Promise<{ res: ApiResponse<JsonRecord>; media: JsonRecord; id: string }> {
  const kind = options.kind ?? (options.mediaType === 'photo' ? 'jpeg' : 'pdf');
  const buffer =
    kind === 'png'
      ? createTinyPng()
      : kind === 'pdf'
        ? createTinyPdf()
        : createTinyJpeg();
  const mimeType =
    kind === 'png'
      ? 'image/png'
      : kind === 'pdf'
        ? 'application/pdf'
        : 'image/jpeg';
  const ext = kind === 'png' ? 'png' : kind === 'pdf' ? 'pdf' : 'jpg';
  const filename = options.filename ?? `${uniqueId(options.mediaType)}.${ext}`;
  const fields: Record<string, string> = {
    mediaType: options.mediaType,
  };
  if (options.listingKind) fields.listingKind = options.listingKind;
  if (options.listingId) fields.listingId = options.listingId;

  const res = await apiUploadFile<JsonRecord>('/api/uploads', {
    token: auth.token,
    cookies: auth.cookies,
    filename,
    mimeType,
    buffer,
    fields,
  });
  const media = unwrapEntity(res.data, ['media', 'item', 'data']);
  const id = res.ok ? readId(media) : '';
  return { res, media, id };
}
