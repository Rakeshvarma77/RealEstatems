export type UserRole = 'buyer' | 'tenant' | 'owner' | 'admin';
export type PublicRegistrableRole = 'buyer' | 'tenant' | 'owner';
export type AuthProvider = 'local' | 'supabase_google';
export type VerificationStatus = 'pending' | 'approved' | 'rejected';
export type ListingKind = 'sale' | 'rental';
export type ListingMediaType = 'photo' | 'ownership_proof' | 'address_proof';
export type StorageProvider = 'supabase' | 'local';
export type VerificationCheckStatus = 'passed' | 'needs_review' | 'failed';
export type NotificationCategory =
  | 'listing_approved'
  | 'listing_rejected'
  | 'new_inquiry'
  | 'visit_scheduled'
  | 'inquiry_updated';

export type SalePropertyType =
  | '1BHK'
  | '2BHK'
  | '3BHK'
  | '4BHK'
  | 'villa'
  | 'plot'
  | 'land'
  | 'commercial';

export type SalePropertyCategory = 'property' | 'land';
export type ReferenceRateCategory = 'residential' | 'land';

export type RentalSharingOption =
  | 'single'
  | 'double'
  | 'triple'
  | 'quad_dorm'
  | 'shared_flat';

export type RentBasis = 'per_room' | 'per_bed';
export type GenderPreference = 'boys' | 'girls' | 'any';
export type FurnishedStatus = 'unfurnished' | 'semi_furnished' | 'fully_furnished';

export type InquiryType = 'inquiry' | 'visit_request';
export type InquiryStatus = 'open' | 'scheduled' | 'responded' | 'closed';
export type VisitMode = 'in_person' | 'video' | 'video_walkthrough';

export type RateBand = 'below' | 'near' | 'above';
export type RateMatchLevel =
  | 'exact_area'
  | 'city_fallback'
  | 'city_residential_fallback';

export type RentalBudgetStatus = 'within_budget' | 'over_budget';

export interface UserPublic {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  isBroker: false;
  city: string | null;
  authProvider: AuthProvider;
  avatarUrl?: string | null;
  emailVerified: boolean;
  createdAt: string;
}

export type User = UserPublic;

export interface ListingMediaItem {
  id: string;
  listingKind: ListingKind | null;
  listingId: string | null;
  ownerId: string;
  mediaType: ListingMediaType;
  storageProvider: StorageProvider;
  bucket: string;
  objectPath: string;
  mimeType: string;
  sizeBytes: number;
  originalName: string;
  url: string;
  createdAt: string;
}

export interface VerificationCheckDetail {
  code: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface VerificationCheckResult {
  id: string;
  listingKind: ListingKind;
  listingId: string;
  provider: string;
  status: VerificationCheckStatus;
  score: number;
  summary: string;
  checks: VerificationCheckDetail[];
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  listingKind?: ListingKind | null;
  listingId?: string | null;
  inquiryId?: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ReferenceRate {
  id: string;
  city: string;
  area: string;
  propertyCategory: ReferenceRateCategory;
  marketRatePerSqft: number;
  govtCircleRatePerSqft: number;
  defaultStampDutyPct: number;
  defaultRegistrationPct: number;
  sourceLabel: string;
  effectiveDate: string;
  updatedBy: string | null;
  updatedAt: string;
}

export interface RateComparisonInput {
  askingPrice: number;
  sizeSqft: number;
  marketRatePerSqft: number;
  govtCircleRatePerSqft: number;
  sourceLabel?: string;
  matchLevel?: RateMatchLevel;
}

export interface RateComparisonResult {
  askingPricePerSqft: number;
  marketRatePerSqft: number;
  govtCircleRatePerSqft: number;
  marketDeltaPerSqft: number;
  marketDeltaPct: number;
  marketBand: RateBand;
  govtDeltaPerSqft: number;
  govtDeltaPct: number;
  govtBand: RateBand;
  sourceLabel: string | null;
  matchLevel: RateMatchLevel | null;
}

export interface EmiInput {
  propertyPrice: number;
  downPayment: number;
  annualRatePct: number;
  tenureYears: number;
}

export interface EmiResult {
  loanPrincipal: number;
  monthlyEmi: number;
  totalPayment: number;
  totalInterest: number;
  months: number;
}

export interface StampDutyInput {
  agreedPrice: number;
  govtGuidanceValue?: number;
  stampDutyPct: number;
  registrationPct: number;
  registrationCap?: number;
  downPayment?: number;
}

export interface StampDutyResult {
  taxableValue: number;
  stampDuty: number;
  registrationFee: number;
  totalStatutory: number;
  upfrontCashRequired: number;
  totalCostWithStatutory: number;
  appliedGuidanceFloor: boolean;
  registrationCapApplied: boolean;
}

export interface RentalSplitInput {
  monthlyRent: number;
  rentBasis: RentBasis;
  sharers: number;
  utilitiesMonthly?: number;
  utilitiesIsTotal?: boolean;
  messIncluded?: boolean;
  messFeeMonthly?: number;
  messFeeIsTotal?: boolean;
  securityDeposit?: number;
  depositIsTotal?: boolean;
  userMonthlyBudget?: number | null;
}

export interface RentalSplitResult {
  sharers: number;
  perPersonRent: number;
  perPersonUtilities: number;
  perPersonMessFee: number;
  perPersonMonthlyTotal: number;
  perPersonDeposit: number;
  perPersonMoveInTotal: number;
  budgetDelta: number | null;
  budgetStatus: RentalBudgetStatus | null;
}

export interface SaleListingPublic {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerCity: string | null;
  title: string;
  description: string;
  city: string;
  area: string;
  addressLine: string;
  latitude: number | null;
  longitude: number | null;
  propertyType: SalePropertyType;
  propertyCategory: SalePropertyCategory;
  configuration: string;
  sizeSqft: number;
  askingPrice: number;
  pricePerSqft: number;
  ownershipProofType: string;
  noBrokerAttestation: true;
  verificationStatus: VerificationStatus;
  verifiedAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  rateComparison: RateComparisonResult | null;
  media?: ListingMediaItem[];
  photos?: ListingMediaItem[];
  autoVerification?: VerificationCheckResult | null;
}

export interface SaleListingPrivate extends SaleListingPublic {
  documentNumber: string;
  ownershipProofRef: string;
  addressProofRef: string;
  verifiedBy: string | null;
  rejectionReason: string | null;
  adminNotes: string | null;
}

export interface RentalListingPublic {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerCity: string | null;
  title: string;
  description: string;
  city: string;
  area: string;
  addressLine: string;
  nearbyHub: string | null;
  latitude: number | null;
  longitude: number | null;
  roomCount: number;
  sharingOption: RentalSharingOption;
  rentBasis: RentBasis;
  maxOccupants: number;
  monthlyRent: number;
  securityDeposit: number;
  utilitiesMonthly: number;
  messIncluded: boolean;
  messFeeMonthly: number;
  genderPreference: GenderPreference;
  bachelorAllowed: boolean;
  studentAllowed: boolean;
  furnishedStatus: FurnishedStatus;
  amenities: string[];
  ownershipProofType: string;
  noBrokerAttestation: true;
  verificationStatus: VerificationStatus;
  verifiedAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  media?: ListingMediaItem[];
  photos?: ListingMediaItem[];
  autoVerification?: VerificationCheckResult | null;
}

export interface RentalListingPrivate extends RentalListingPublic {
  documentNumber: string;
  ownershipProofRef: string;
  addressProofRef: string;
  verifiedBy: string | null;
  rejectionReason: string | null;
  adminNotes: string | null;
}

export interface InquiryRecord {
  id: string;
  listingKind: ListingKind;
  saleId: string | null;
  rentalId: string | null;
  listingTitle: string;
  listingCity: string;
  listingArea: string;
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  requesterPhone: string;
  ownerId: string;
  ownerName: string;
  inquiryType: InquiryType;
  preferredVisitDate: string | null;
  preferredVisitSlot: string | null;
  visitMode: VisitMode | null;
  occupantCount: number | null;
  message: string;
  status: InquiryStatus;
  ownerReply: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAuditLogRecord {
  id: string;
  adminId: string;
  action: string;
  targetType: string;
  targetId: string;
  notes: string | null;
  createdAt: string;
}
