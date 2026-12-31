import type {
  AdminAuditLogRecord,
  InquiryRecord,
  ListingMediaItem,
  ListingMediaType,
  PublicRegistrableRole,
  ReferenceRate,
  RentalListingPrivate,
  RentalListingPublic,
  SaleListingPrivate,
  SaleListingPublic,
  UserPublic,
} from '../../shared/types';

const TOKEN_KEY = 'directestate-token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore storage errors */
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    detail?: string;
    details?: Record<string, string[] | undefined>;
  };
  if (!res.ok) {
    const fieldMsg = data.details
      ? Object.values(data.details).flat().filter(Boolean).join(' ')
      : '';
    const msg = fieldMsg
      ? `${data.error || 'Invalid request.'} ${fieldMsg}`
      : data.detail
        ? `${data.error || 'Server error'} (${data.detail})`
        : data.error || `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export const fmtINR = (value: number): string => {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2).replace(/\.?0+$/, '')} L`;
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
};

export const api = {
  health: () => request<{ status: string; database: string; brokerMode: string }>('/api/health'),

  register: (body: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    role: PublicRegistrableRole;
    city?: string;
  }) =>
    request<{ token: string; user: UserPublic }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (email: string, password: string) =>
    request<{ token: string; user: UserPublic }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  supabaseSync: (body: {
    accessToken: string;
    role?: PublicRegistrableRole;
    phone?: string;
    city?: string;
  }) =>
    request<{ user: UserPublic; needsProfileCompletion?: boolean }>('/api/auth/supabase', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateProfile: (body: {
    fullName?: string;
    phone?: string;
    city?: string;
    role?: PublicRegistrableRole;
  }) =>
    request<{ user: UserPublic }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => request<{ user: UserPublic }>('/api/auth/me'),

  sales: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && String(v).trim() !== '') qs.set(k, String(v));
    }
    const qStr = qs.toString();
    return request<{ items: SaleListingPublic[]; total: number; page: number; limit: number }>(
      `/api/sales${qStr ? `?${qStr}` : ''}`,
    );
  },

  saleById: (id: string) => request<{ sale: SaleListingPublic }>(`/api/sales/${id}`),

  createSale: (body: Record<string, unknown>) =>
    request<{ sale: SaleListingPrivate }>('/api/sales', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  rentals: (params: Record<string, string | number | boolean | undefined> = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && String(v).trim() !== '') qs.set(k, String(v));
    }
    const qStr = qs.toString();
    return request<{ items: RentalListingPublic[]; total: number; page: number; limit: number }>(
      `/api/rentals${qStr ? `?${qStr}` : ''}`,
    );
  },

  rentalById: (id: string) => request<{ rental: RentalListingPublic }>(`/api/rentals/${id}`),

  createRental: (body: Record<string, unknown>) =>
    request<{ rental: RentalListingPrivate }>('/api/rentals', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  referenceRates: (params: { city?: string; propertyCategory?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.city) qs.set('city', params.city);
    if (params.propertyCategory) qs.set('propertyCategory', params.propertyCategory);
    const qStr = qs.toString();
    return request<{ rates: ReferenceRate[] }>(`/api/reference-rates${qStr ? `?${qStr}` : ''}`);
  },

  ownerListings: () =>
    request<{ sales: SaleListingPrivate[]; rentals: RentalListingPrivate[] }>('/api/owner/listings'),

  updateOwnerListing: (kind: 'sale' | 'rental', id: string, body: Record<string, unknown>) =>
    request<{ sale?: SaleListingPrivate; rental?: RentalListingPrivate }>(
      `/api/owner/listings/${kind}/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  adminListings: (params: { status?: string; kind?: string; city?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.kind) qs.set('kind', params.kind);
    if (params.city) qs.set('city', params.city);
    const qStr = qs.toString();
    return request<{ sales: SaleListingPrivate[]; rentals: RentalListingPrivate[] }>(
      `/api/admin/listings${qStr ? `?${qStr}` : ''}`,
    );
  },

  verifyListing: (
    kind: 'sale' | 'rental',
    id: string,
    body: { decision: 'approved' | 'rejected'; rejectionReason?: string; adminNotes?: string },
  ) =>
    request<{ sale?: SaleListingPrivate; rental?: RentalListingPrivate }>(
      `/api/admin/listings/${kind}/${id}/verify`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  auditLogs: () => request<{ logs: AdminAuditLogRecord[] }>('/api/admin/audit-logs'),

  createReferenceRate: (body: Record<string, unknown>) =>
    request<{ rate: ReferenceRate }>('/api/admin/reference-rates', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateReferenceRate: (id: string, body: Record<string, unknown>) =>
    request<{ rate: ReferenceRate }>(`/api/admin/reference-rates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  deleteReferenceRate: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/admin/reference-rates/${id}`, {
      method: 'DELETE',
    }),

  createInquiry: (body: {
    listingKind: 'sale' | 'rental';
    listingId: string;
    inquiryType: 'inquiry' | 'visit_request';
    preferredVisitDate?: string;
    preferredVisitSlot?: string;
    visitMode?: 'in_person' | 'video';
    occupantCount?: number;
    message: string;
  }) =>
    request<{ inquiry: InquiryRecord }>('/api/inquiries', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  sentInquiries: () => request<{ inquiries: InquiryRecord[] }>('/api/inquiries/sent'),
  receivedInquiries: () => request<{ inquiries: InquiryRecord[] }>('/api/inquiries/received'),

  updateInquiry: (
    id: string,
    body: { status?: 'open' | 'scheduled' | 'responded' | 'closed'; ownerReply?: string },
  ) =>
    request<{ inquiry: InquiryRecord }>(`/api/inquiries/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  uploadMedia: async (file: File, mediaType: ListingMediaType): Promise<{ media: ListingMediaItem }> => {
    const token = getStoredToken();
    const form = new FormData();
    form.append('mediaType', mediaType);
    form.append('file', file);
    const res = await fetch('/api/media/upload', {
      method: 'POST',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: form,
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; media?: ListingMediaItem };
    if (!res.ok || !data.media) {
      throw new ApiError(res.status, data.error || `Upload failed (${res.status})`);
    }
    return { media: data.media };
  },

  deleteMedia: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/media/${id}`, { method: 'DELETE' }),
};
