import {
  comparePriceWithReferenceRates,
  findMatchingReferenceRate,
} from '../../../shared/calculators.ts';
import type {
  AdminAuditLogRecord,
  FurnishedStatus,
  GenderPreference,
  InquiryRecord,
  InquiryStatus,
  InquiryType,
  ListingKind,
  RateComparisonResult,
  ReferenceRate,
  ReferenceRateCategory,
  RentBasis,
  RentalListingPrivate,
  RentalListingPublic,
  RentalSharingOption,
  SaleListingPrivate,
  SaleListingPublic,
  SalePropertyCategory,
  SalePropertyType,
  UserPublic,
  UserRole,
  VerificationStatus,
  VisitMode,
} from '../../../shared/types.ts';

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : String(val);
}

function toNum(val: string | number | null | undefined): number {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') return Number(val);
  return 0;
}

function toNullableNum(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function mapUserPublic(row: Record<string, unknown>): UserPublic {
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role: row.role as UserRole,
    isBroker: false,
    city: row.city ? String(row.city) : null,
    authProvider:
      row.auth_provider === 'supabase_google' ? 'supabase_google' : 'local',
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    emailVerified: Boolean(row.email_verified),
    createdAt: toIso(row.created_at as Date | string) ?? new Date().toISOString(),
  };
}

export function mapReferenceRate(row: Record<string, unknown>): ReferenceRate {
  const effectiveRaw = row.effective_date;
  const effectiveDate =
    effectiveRaw instanceof Date
      ? effectiveRaw.toISOString().slice(0, 10)
      : String(effectiveRaw).slice(0, 10);

  return {
    id: String(row.id),
    city: String(row.city),
    area: String(row.area),
    propertyCategory: row.property_category as ReferenceRateCategory,
    marketRatePerSqft: toNum(row.market_rate_per_sqft as string | number),
    govtCircleRatePerSqft: toNum(row.govt_circle_rate_per_sqft as string | number),
    defaultStampDutyPct: toNum(row.default_stamp_duty_pct as string | number),
    defaultRegistrationPct: toNum(row.default_registration_pct as string | number),
    sourceLabel: String(row.source_label),
    effectiveDate,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    updatedAt: toIso(row.updated_at as Date | string) ?? new Date().toISOString(),
  };
}

export function computeRateComparisonForRow(
  city: string,
  area: string,
  propertyCategory: SalePropertyCategory,
  askingPrice: number,
  sizeSqft: number,
  rates: readonly ReferenceRate[],
): RateComparisonResult | null {
  const match = findMatchingReferenceRate(rates, city, area, propertyCategory);
  if (!match) return null;
  return comparePriceWithReferenceRates({
    askingPrice,
    sizeSqft,
    marketRatePerSqft: match.rate.marketRatePerSqft,
    govtCircleRatePerSqft: match.rate.govtCircleRatePerSqft,
    sourceLabel: match.rate.sourceLabel,
    matchLevel: match.matchLevel,
  });
}

export function mapSalePublic(
  row: Record<string, unknown>,
  rates: readonly ReferenceRate[] = [],
): SaleListingPublic {
  const sizeSqft = toNum(row.size_sqft as string | number);
  const askingPrice = toNum(row.asking_price as string | number);
  const city = String(row.city);
  const area = String(row.area);
  const propertyCategory = row.property_category as SalePropertyCategory;

  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    ownerName: String(row.owner_name ?? 'Verified Owner'),
    ownerCity: row.owner_city ? String(row.owner_city) : null,
    title: String(row.title),
    description: String(row.description),
    city,
    area,
    addressLine: String(row.address_line),
    latitude: toNullableNum(row.latitude as string | number | null),
    longitude: toNullableNum(row.longitude as string | number | null),
    propertyType: row.property_type as SalePropertyType,
    propertyCategory,
    configuration: String(row.configuration),
    sizeSqft,
    askingPrice,
    pricePerSqft: toNum(row.price_per_sqft as string | number),
    ownershipProofType: String(row.ownership_proof_type),
    noBrokerAttestation: true,
    verificationStatus: row.verification_status as VerificationStatus,
    verifiedAt: toIso(row.verified_at as Date | string | null),
    isActive: Boolean(row.is_active),
    createdAt: toIso(row.created_at as Date | string) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at as Date | string) ?? new Date().toISOString(),
    rateComparison: computeRateComparisonForRow(
      city,
      area,
      propertyCategory,
      askingPrice,
      sizeSqft,
      rates,
    ),
  };
}

export function mapSalePrivate(
  row: Record<string, unknown>,
  rates: readonly ReferenceRate[] = [],
): SaleListingPrivate {
  return {
    ...mapSalePublic(row, rates),
    documentNumber: String(row.document_number),
    ownershipProofRef: String(row.ownership_proof_ref),
    addressProofRef: String(row.address_proof_ref),
    verifiedBy: row.verified_by ? String(row.verified_by) : null,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    adminNotes: row.admin_notes ? String(row.admin_notes) : null,
  };
}

export function mapRentalPublic(row: Record<string, unknown>): RentalListingPublic {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    ownerName: String(row.owner_name ?? 'Verified Owner'),
    ownerCity: row.owner_city ? String(row.owner_city) : null,
    title: String(row.title),
    description: String(row.description),
    city: String(row.city),
    area: String(row.area),
    addressLine: String(row.address_line),
    nearbyHub: row.nearby_hub ? String(row.nearby_hub) : null,
    latitude: toNullableNum(row.latitude as string | number | null),
    longitude: toNullableNum(row.longitude as string | number | null),
    roomCount: toNum(row.room_count as string | number),
    sharingOption: row.sharing_option as RentalSharingOption,
    rentBasis: row.rent_basis as RentBasis,
    maxOccupants: toNum(row.max_occupants as string | number),
    monthlyRent: toNum(row.monthly_rent as string | number),
    securityDeposit: toNum(row.security_deposit as string | number),
    utilitiesMonthly: toNum(row.utilities_monthly as string | number),
    messIncluded: Boolean(row.mess_included),
    messFeeMonthly: toNum(row.mess_fee_monthly as string | number),
    genderPreference: row.gender_preference as GenderPreference,
    bachelorAllowed: Boolean(row.bachelor_allowed),
    studentAllowed: Boolean(row.student_allowed),
    furnishedStatus: row.furnished_status as FurnishedStatus,
    amenities: Array.isArray(row.amenities) ? row.amenities.map(String) : [],
    ownershipProofType: String(row.ownership_proof_type),
    noBrokerAttestation: true,
    verificationStatus: row.verification_status as VerificationStatus,
    verifiedAt: toIso(row.verified_at as Date | string | null),
    isActive: Boolean(row.is_active),
    createdAt: toIso(row.created_at as Date | string) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at as Date | string) ?? new Date().toISOString(),
  };
}

export function mapRentalPrivate(row: Record<string, unknown>): RentalListingPrivate {
  return {
    ...mapRentalPublic(row),
    documentNumber: String(row.document_number),
    ownershipProofRef: String(row.ownership_proof_ref),
    addressProofRef: String(row.address_proof_ref),
    verifiedBy: row.verified_by ? String(row.verified_by) : null,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    adminNotes: row.admin_notes ? String(row.admin_notes) : null,
  };
}

export function mapInquiry(row: Record<string, unknown>): InquiryRecord {
  const prefDate = row.preferred_visit_date;
  return {
    id: String(row.id),
    listingKind: row.listing_kind as ListingKind,
    saleId: row.sale_id ? String(row.sale_id) : null,
    rentalId: row.rental_id ? String(row.rental_id) : null,
    listingTitle: String(row.listing_title ?? ''),
    listingCity: String(row.listing_city ?? ''),
    listingArea: String(row.listing_area ?? ''),
    requesterId: String(row.requester_id),
    requesterName: String(row.requester_name ?? ''),
    requesterEmail: String(row.requester_email ?? ''),
    requesterPhone: String(row.requester_phone ?? ''),
    ownerId: String(row.owner_id),
    ownerName: String(row.owner_name ?? ''),
    inquiryType: row.inquiry_type as InquiryType,
    preferredVisitDate: prefDate
      ? prefDate instanceof Date
        ? prefDate.toISOString().slice(0, 10)
        : String(prefDate).slice(0, 10)
      : null,
    preferredVisitSlot: row.preferred_visit_slot ? String(row.preferred_visit_slot) : null,
    visitMode: (row.visit_mode as VisitMode) ?? null,
    occupantCount: toNullableNum(row.occupant_count as string | number | null),
    message: String(row.message),
    status: row.status as InquiryStatus,
    ownerReply: row.owner_reply ? String(row.owner_reply) : null,
    createdAt: toIso(row.created_at as Date | string) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at as Date | string) ?? new Date().toISOString(),
  };
}

export function mapAuditLog(row: Record<string, unknown>): AdminAuditLogRecord {
  return {
    id: String(row.id),
    adminId: String(row.admin_id),
    action: String(row.action),
    targetType: String(row.target_type),
    targetId: String(row.target_id),
    notes: row.notes ? String(row.notes) : null,
    createdAt: toIso(row.created_at as Date | string) ?? new Date().toISOString(),
  };
}
