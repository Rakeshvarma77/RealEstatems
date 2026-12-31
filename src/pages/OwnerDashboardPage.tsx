import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Building2,
  Clock,
  GraduationCap,
  MessageSquare,
  Plus,
  XCircle,
} from 'lucide-react';
import type {
  InquiryRecord,
  ListingMediaItem,
  RentalListingPrivate,
  SaleListingPrivate,
} from '../../shared/types';
import { api, fmtINR } from '../api/client';
import { MediaUploadPanel } from '../components/MediaUploadPanel';
import { useAuth } from '../context/AuthContext';

export type OwnerTab = 'listings' | 'submit-sale' | 'submit-rental' | 'inquiries';

const statusBadge = (status: string) =>
  status === 'approved'
    ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/20'
    : status === 'rejected'
      ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/20'
      : 'bg-amber-50 text-amber-800 ring-1 ring-amber-600/20';

export function OwnerDashboardPage({
  activeTab,
  onTabChange,
  onToast,
  onRequireAuth,
}: {
  activeTab?: OwnerTab;
  onTabChange?: (next: OwnerTab) => void;
  onToast: (msg: string) => void;
  onRequireAuth: () => void;
}) {
  const { user } = useAuth();
  const [internalTab, setInternalTab] = useState<OwnerTab>('listings');
  const tab = activeTab ?? internalTab;
  const setTab = (next: OwnerTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [saleUploads, setSaleUploads] = useState<ListingMediaItem[]>([]);
  const [rentalUploads, setRentalUploads] = useState<ListingMediaItem[]>([]);
  const [sales, setSales] = useState<SaleListingPrivate[]>([]);
  const [rentals, setRentals] = useState<RentalListingPrivate[]>([]);
  const [inquiries, setInquiries] = useState<InquiryRecord[]>([]);
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);

  // Sale submission state
  const [saleForm, setSaleForm] = useState({
    title: '',
    description: '',
    city: 'Bengaluru',
    area: '',
    addressLine: '',
    propertyType: '2BHK',
    propertyCategory: 'property',
    configuration: '2BHK',
    sizeSqft: '1200',
    askingPrice: '',
    documentNumber: '',
    ownershipProofType: 'Sale Deed & Khata Extract',
    ownershipProofRef: '',
    addressProofRef: '',
    noBrokerAttestation: true,
  });

  // Rental submission state
  const [rentalForm, setRentalForm] = useState({
    title: '',
    description: '',
    city: 'Pune',
    area: '',
    addressLine: '',
    nearbyHub: '',
    roomCount: '1',
    sharingOption: 'double',
    rentBasis: 'per_bed',
    maxOccupants: '2',
    monthlyRent: '',
    securityDeposit: '10000',
    utilitiesMonthly: '1000',
    messIncluded: false,
    messFeeMonthly: '0',
    genderPreference: 'any',
    furnishedStatus: 'semi_furnished',
    amenities: 'Wi-Fi, RO Water, Power Backup',
    documentNumber: '',
    ownershipProofType: 'Property Tax Receipt & Electricity Bill',
    ownershipProofRef: '',
    addressProofRef: '',
    noBrokerAttestation: true,
  });

  const loadData = async () => {
    if (!user || user.role !== 'owner') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [l, i] = await Promise.all([api.ownerListings(), api.receivedInquiries()]);
      setSales(l.sales);
      setRentals(l.rentals);
      setInquiries(i.inquiries);
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to load owner data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

  if (!user || user.role !== 'owner') {
    return (
      <div className="card p-10 text-center space-y-3 max-w-lg mx-auto">
        <Building2 size={30} className="mx-auto text-[#790B13]" />
        <h2 className="font-display text-2xl font-semibold">Owner / Landlord Portal</h2>
        <p className="text-sm text-stone-600">
          Sign in with an Owner / Landlord account to submit verified properties or rental
          rooms and reply directly to buyers and tenants.
        </p>
        <button type="button" onClick={onRequireAuth} className="btn-primary">
          Sign in / Register as Owner
        </button>
      </div>
    );
  }

  const submitSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');
    setBusy(true);
    try {
      await api.createSale({
        ...saleForm,
        sizeSqft: Number(saleForm.sizeSqft),
        askingPrice: Number(saleForm.askingPrice),
        mediaIds: saleUploads.map((m) => m.id),
      });
      setSaleUploads([]);
      onToast('Sale property submitted! Anti-fake pre-check ran and it is pending admin approval.');
      setTab('listings');
      await loadData();
    } catch (ex) {
      setFormErr(ex instanceof Error ? ex.message : 'Could not submit sale listing');
    } finally {
      setBusy(false);
    }
  };

  const submitRental = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');
    setBusy(true);
    try {
      await api.createRental({
        ...rentalForm,
        roomCount: Number(rentalForm.roomCount),
        maxOccupants: Number(rentalForm.maxOccupants),
        monthlyRent: Number(rentalForm.monthlyRent),
        securityDeposit: Number(rentalForm.securityDeposit),
        utilitiesMonthly: Number(rentalForm.utilitiesMonthly),
        messFeeMonthly: Number(rentalForm.messFeeMonthly),
        amenities: rentalForm.amenities
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        mediaIds: rentalUploads.map((m) => m.id),
      });
      setRentalUploads([]);
      onToast('Rental room submitted! Anti-fake pre-check ran and it is pending admin approval.');
      setTab('listings');
      await loadData();
    } catch (ex) {
      setFormErr(ex instanceof Error ? ex.message : 'Could not submit rental listing');
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (kind: 'sale' | 'rental', id: string, current: boolean) => {
    try {
      await api.updateOwnerListing(kind, id, { isActive: !current });
      onToast(!current ? 'Listing reactivated' : 'Listing hidden from public search');
      await loadData();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Update failed');
    }
  };

  const sendReply = async (id: string) => {
    const reply = (replyMap[id] || '').trim();
    if (!reply) return;
    try {
      await api.updateInquiry(id, { status: 'responded', ownerReply: reply });
      setReplyMap((m) => ({ ...m, [id]: '' }));
      onToast('Reply sent directly to the buyer/tenant.');
      await loadData();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Could not send reply');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E6D3B8] pb-4">
        <p className="text-xs font-bold uppercase tracking-wider text-[#790B13]">
          Owner &amp; Landlord Workspace
        </p>
        <h1 className="font-display text-3xl font-semibold text-[#261314] mt-1">
          Submit &amp; Manage Your Listings
        </h1>
        <p className="text-sm text-stone-500 mt-1">
          Every listing starts as <strong>pending</strong> and goes live only after admin checks
          your document numbers and ownership proof.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['listings', `My Listings (${sales.length + rentals.length})`],
            ['submit-sale', '+ Submit Sale Property / Land'],
            ['submit-rental', '+ Submit Rental'],
            ['inquiries', `Direct Inquiries (${inquiries.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key);
              setFormErr('');
            }}
            className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition ${
              tab === key
                ? 'bg-[#261314] text-white'
                : 'bg-white border border-[#E6D3B8] text-stone-700 hover:bg-stone-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'listings' && (
        <div className="space-y-4">
          {loading ? (
            <div className="card p-8 text-center text-sm text-stone-500">Loading your listings…</div>
          ) : sales.length + rentals.length === 0 ? (
            <div className="card p-10 text-center space-y-2">
              <Plus size={28} className="mx-auto text-stone-300" />
              <p className="font-semibold">You haven&apos;t submitted any listings yet</p>
              <p className="text-sm text-stone-500">
                Use the buttons above to submit a property/land for sale or a rental room.
              </p>
            </div>
          ) : (
            <>
              {sales.map((s) => (
                <div key={s.id} className="card p-5 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase text-[#790B13] inline-flex items-center gap-1">
                        <Building2 size={13} /> Sale · {s.propertyType}
                      </span>
                      <h3 className="font-semibold text-base text-[#261314] mt-0.5">{s.title}</h3>
                      <p className="text-xs text-stone-500">
                        {s.area}, {s.city} · {fmtINR(s.askingPrice)} · Doc: {s.documentNumber}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-full capitalize inline-flex items-center gap-1 ${statusBadge(s.verificationStatus)}`}
                      >
                        {s.verificationStatus === 'approved' ? (
                          <BadgeCheck size={13} />
                        ) : s.verificationStatus === 'rejected' ? (
                          <XCircle size={13} />
                        ) : (
                          <Clock size={13} />
                        )}
                        {s.verificationStatus}
                      </span>
                      {s.verificationStatus === 'approved' && (
                        <button
                          type="button"
                          onClick={() => toggleActive('sale', s.id, s.isActive)}
                          className="btn-secondary !py-1.5 !px-3 !text-xs"
                        >
                          {s.isActive ? 'Pause' : 'Resume'}
                        </button>
                      )}
                    </div>
                  </div>
                  {s.autoVerification && (
                    <p
                      className={`text-[11px] rounded-lg px-3 py-1.5 border ${
                        s.autoVerification.status === 'passed'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : s.autoVerification.status === 'failed'
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      <strong>Anti-fake check:</strong> {s.autoVerification.summary}
                    </p>
                  )}
                  {s.rejectionReason && (
                    <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                      <strong>Admin rejection reason:</strong> {s.rejectionReason}
                    </p>
                  )}
                </div>
              ))}

              {rentals.map((r) => (
                <div key={r.id} className="card p-5 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase text-[#5B1F31] inline-flex items-center gap-1">
                        <GraduationCap size={13} /> Rental · {r.sharingOption.replace('_', ' ')}
                      </span>
                      <h3 className="font-semibold text-base text-[#261314] mt-0.5">{r.title}</h3>
                      <p className="text-xs text-stone-500">
                        {r.area}, {r.city} · {fmtINR(r.monthlyRent)}/{r.rentBasis === 'per_bed' ? 'bed' : 'room'} · Doc: {r.documentNumber}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-full capitalize inline-flex items-center gap-1 ${statusBadge(r.verificationStatus)}`}
                      >
                        {r.verificationStatus === 'approved' ? (
                          <BadgeCheck size={13} />
                        ) : r.verificationStatus === 'rejected' ? (
                          <XCircle size={13} />
                        ) : (
                          <Clock size={13} />
                        )}
                        {r.verificationStatus}
                      </span>
                      {r.verificationStatus === 'approved' && (
                        <button
                          type="button"
                          onClick={() => toggleActive('rental', r.id, r.isActive)}
                          className="btn-secondary !py-1.5 !px-3 !text-xs"
                        >
                          {r.isActive ? 'Pause' : 'Resume'}
                        </button>
                      )}
                    </div>
                  </div>
                  {r.autoVerification && (
                    <p
                      className={`text-[11px] rounded-lg px-3 py-1.5 border ${
                        r.autoVerification.status === 'passed'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : r.autoVerification.status === 'failed'
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      <strong>Anti-fake check:</strong> {r.autoVerification.summary}
                    </p>
                  )}
                  {r.rejectionReason && (
                    <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                      <strong>Admin rejection reason:</strong> {r.rejectionReason}
                    </p>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {tab === 'submit-sale' && (
        <form onSubmit={submitSale} className="card p-6 space-y-4 max-w-3xl">
          <h2 className="font-display text-xl font-semibold text-[#261314]">
            Submit Property or Land for Verification
          </h2>
          <div className="grid sm:grid-cols-2 gap-3.5">
            <label className="block sm:col-span-2">
              <span className="lbl">Listing Title *</span>
              <input
                required
                value={saleForm.title}
                onChange={(e) => setSaleForm({ ...saleForm, title: e.target.value })}
                className="input"
                placeholder="e.g. Sunlit 2BHK Apartment in Whitefield"
              />
            </label>
            <label className="block">
              <span className="lbl">Property Type *</span>
              <select
                value={saleForm.propertyType}
                onChange={(e) => {
                  const pt = e.target.value;
                  setSaleForm({
                    ...saleForm,
                    propertyType: pt,
                    propertyCategory: pt === 'plot' || pt === 'land' ? 'land' : 'property',
                    configuration: pt,
                  });
                }}
                className="input"
              >
                {['1BHK', '2BHK', '3BHK', '4BHK', 'villa', 'plot', 'land', 'commercial'].map((t) => (
                  <option key={t} value={t}>
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="lbl">Size (sq.ft) *</span>
              <input
                required
                type="number"
                min={1}
                value={saleForm.sizeSqft}
                onChange={(e) => setSaleForm({ ...saleForm, sizeSqft: e.target.value })}
                className="input"
              />
            </label>
            <label className="block">
              <span className="lbl">Asking Price (₹) *</span>
              <input
                required
                type="number"
                min={1}
                value={saleForm.askingPrice}
                onChange={(e) => setSaleForm({ ...saleForm, askingPrice: e.target.value })}
                className="input"
                placeholder="e.g. 9600000"
              />
            </label>
            <label className="block">
              <span className="lbl">City *</span>
              <input
                required
                value={saleForm.city}
                onChange={(e) => setSaleForm({ ...saleForm, city: e.target.value })}
                className="input"
              />
            </label>
            <label className="block">
              <span className="lbl">Area / Locality *</span>
              <input
                required
                value={saleForm.area}
                onChange={(e) => setSaleForm({ ...saleForm, area: e.target.value })}
                className="input"
                placeholder="e.g. Whitefield"
              />
            </label>
            <label className="block">
              <span className="lbl">Full Address *</span>
              <input
                required
                value={saleForm.addressLine}
                onChange={(e) => setSaleForm({ ...saleForm, addressLine: e.target.value })}
                className="input"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="lbl">Description *</span>
              <textarea
                required
                rows={3}
                value={saleForm.description}
                onChange={(e) => setSaleForm({ ...saleForm, description: e.target.value })}
                className="input"
              />
            </label>
          </div>

          <div className="border-t border-[#E6D3B8] pt-4 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-[#790B13]">
              Private Verification Proofs (Hidden from Public — Admin Only)
            </p>
            <div className="grid sm:grid-cols-2 gap-3.5">
              <label className="block">
                <span className="lbl">Property Document Number *</span>
                <input
                  required
                  value={saleForm.documentNumber}
                  onChange={(e) => setSaleForm({ ...saleForm, documentNumber: e.target.value })}
                  className="input"
                  placeholder="e.g. KA-BLR-SALE-2026-009"
                />
              </label>
              <label className="block">
                <span className="lbl">Ownership Proof Type *</span>
                <input
                  required
                  value={saleForm.ownershipProofType}
                  onChange={(e) =>
                    setSaleForm({ ...saleForm, ownershipProofType: e.target.value })
                  }
                  className="input"
                />
              </label>
              <label className="block">
                <span className="lbl">Ownership Proof Reference *</span>
                <input
                  required
                  value={saleForm.ownershipProofRef}
                  onChange={(e) =>
                    setSaleForm({ ...saleForm, ownershipProofRef: e.target.value })
                  }
                  className="input"
                  placeholder="e.g. Sale Deed / Khata / Patta Ref"
                />
              </label>
              <label className="block">
                <span className="lbl">Address Proof Reference *</span>
                <input
                  required
                  value={saleForm.addressProofRef}
                  onChange={(e) =>
                    setSaleForm({ ...saleForm, addressProofRef: e.target.value })
                  }
                  className="input"
                  placeholder="e.g. Electricity Bill / Tax Receipt Ref"
                />
              </label>
            </div>
          </div>

          <MediaUploadPanel items={saleUploads} onChange={setSaleUploads} accent="sales" />

          <label className="flex items-start gap-2.5 text-sm text-stone-700 cursor-pointer">
            <input
              type="checkbox"
              required
              checked={saleForm.noBrokerAttestation}
              onChange={(e) =>
                setSaleForm({ ...saleForm, noBrokerAttestation: e.target.checked })
              }
              className="w-4 h-4 mt-0.5 accent-[#790B13]"
            />
            <span>
              I confirm I am the real property/land owner and not a broker or intermediary.
            </span>
          </label>

          {formErr && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              {formErr}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn-primary py-3 px-6">
            {busy ? 'Submitting…' : 'Submit for Admin Verification'}
          </button>
        </form>
      )}

      {tab === 'submit-rental' && (
        <form onSubmit={submitRental} className="card p-6 space-y-4 max-w-3xl">
          <h2 className="font-display text-xl font-semibold text-[#261314]">
            Submit Rental Property / Room
          </h2>
          <div className="grid sm:grid-cols-2 gap-3.5">
            <label className="block sm:col-span-2">
              <span className="lbl">Listing Title *</span>
              <input
                required
                value={rentalForm.title}
                onChange={(e) => setRentalForm({ ...rentalForm, title: e.target.value })}
                className="input"
                placeholder="e.g. Budget Double-Sharing Room near Symbiosis"
              />
            </label>
            <label className="block">
              <span className="lbl">City *</span>
              <input
                required
                value={rentalForm.city}
                onChange={(e) => setRentalForm({ ...rentalForm, city: e.target.value })}
                className="input"
              />
            </label>
            <label className="block">
              <span className="lbl">Area *</span>
              <input
                required
                value={rentalForm.area}
                onChange={(e) => setRentalForm({ ...rentalForm, area: e.target.value })}
                className="input"
              />
            </label>
            <label className="block">
              <span className="lbl">Full Address *</span>
              <input
                required
                value={rentalForm.addressLine}
                onChange={(e) => setRentalForm({ ...rentalForm, addressLine: e.target.value })}
                className="input"
              />
            </label>
            <label className="block">
              <span className="lbl">Nearby Landmark / Hub</span>
              <input
                value={rentalForm.nearbyHub}
                onChange={(e) => setRentalForm({ ...rentalForm, nearbyHub: e.target.value })}
                className="input"
                placeholder="e.g. IIIT Hyderabad, Metro"
              />
            </label>
            <label className="block">
              <span className="lbl">Sharing Option *</span>
              <select
                value={rentalForm.sharingOption}
                onChange={(e) => setRentalForm({ ...rentalForm, sharingOption: e.target.value })}
                className="input"
              >
                <option value="single">Single Room</option>
                <option value="double">Double Sharing</option>
                <option value="triple">Triple Sharing</option>
                <option value="quad_dorm">4-Sharing / Dorm</option>
                <option value="shared_flat">Shared Flat</option>
              </select>
            </label>
            <label className="block">
              <span className="lbl">Rent Basis *</span>
              <select
                value={rentalForm.rentBasis}
                onChange={(e) => setRentalForm({ ...rentalForm, rentBasis: e.target.value })}
                className="input"
              >
                <option value="per_bed">Per Bed</option>
                <option value="per_room">Per Room / Whole Flat</option>
              </select>
            </label>
            <label className="block">
              <span className="lbl">Monthly Rent (₹) *</span>
              <input
                required
                type="number"
                min={1}
                value={rentalForm.monthlyRent}
                onChange={(e) => setRentalForm({ ...rentalForm, monthlyRent: e.target.value })}
                className="input"
              />
            </label>
            <label className="block">
              <span className="lbl">Security Deposit (₹)</span>
              <input
                type="number"
                min={0}
                value={rentalForm.securityDeposit}
                onChange={(e) =>
                  setRentalForm({ ...rentalForm, securityDeposit: e.target.value })
                }
                className="input"
              />
            </label>
            <label className="block">
              <span className="lbl">Rooms</span>
              <input
                type="number"
                min={1}
                value={rentalForm.roomCount}
                onChange={(e) => setRentalForm({ ...rentalForm, roomCount: e.target.value })}
                className="input"
              />
            </label>
            <label className="block">
              <span className="lbl">Max Occupants</span>
              <input
                type="number"
                min={1}
                value={rentalForm.maxOccupants}
                onChange={(e) => setRentalForm({ ...rentalForm, maxOccupants: e.target.value })}
                className="input"
              />
            </label>
            <label className="block">
              <span className="lbl">Gender Preference</span>
              <select
                value={rentalForm.genderPreference}
                onChange={(e) =>
                  setRentalForm({ ...rentalForm, genderPreference: e.target.value })
                }
                className="input"
              >
                <option value="any">Any</option>
                <option value="boys">Boys</option>
                <option value="girls">Girls</option>
              </select>
            </label>
            <label className="block">
              <span className="lbl">Furnishing</span>
              <select
                value={rentalForm.furnishedStatus}
                onChange={(e) =>
                  setRentalForm({ ...rentalForm, furnishedStatus: e.target.value })
                }
                className="input"
              >
                <option value="fully_furnished">Fully Furnished</option>
                <option value="semi_furnished">Semi Furnished</option>
                <option value="unfurnished">Unfurnished</option>
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="lbl">Amenities (comma-separated)</span>
              <input
                value={rentalForm.amenities}
                onChange={(e) => setRentalForm({ ...rentalForm, amenities: e.target.value })}
                className="input"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="lbl">Description *</span>
              <textarea
                required
                rows={3}
                value={rentalForm.description}
                onChange={(e) => setRentalForm({ ...rentalForm, description: e.target.value })}
                className="input"
              />
            </label>
          </div>

          <div className="border-t border-[#E6D3B8] pt-4 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-[#5B1F31]">
              Private Ownership &amp; Address Proofs (Admin Only)
            </p>
            <div className="grid sm:grid-cols-2 gap-3.5">
              <label className="block">
                <span className="lbl">Document Number *</span>
                <input
                  required
                  value={rentalForm.documentNumber}
                  onChange={(e) =>
                    setRentalForm({ ...rentalForm, documentNumber: e.target.value })
                  }
                  className="input"
                />
              </label>
              <label className="block">
                <span className="lbl">Proof Type *</span>
                <input
                  required
                  value={rentalForm.ownershipProofType}
                  onChange={(e) =>
                    setRentalForm({ ...rentalForm, ownershipProofType: e.target.value })
                  }
                  className="input"
                />
              </label>
              <label className="block">
                <span className="lbl">Ownership Proof Ref *</span>
                <input
                  required
                  value={rentalForm.ownershipProofRef}
                  onChange={(e) =>
                    setRentalForm({ ...rentalForm, ownershipProofRef: e.target.value })
                  }
                  className="input"
                />
              </label>
              <label className="block">
                <span className="lbl">Address Proof Ref *</span>
                <input
                  required
                  value={rentalForm.addressProofRef}
                  onChange={(e) =>
                    setRentalForm({ ...rentalForm, addressProofRef: e.target.value })
                  }
                  className="input"
                />
              </label>
            </div>
          </div>

          <MediaUploadPanel items={rentalUploads} onChange={setRentalUploads} accent="rental" />

          <label className="flex items-start gap-2.5 text-sm text-stone-700 cursor-pointer">
            <input
              type="checkbox"
              required
              checked={rentalForm.noBrokerAttestation}
              onChange={(e) =>
                setRentalForm({ ...rentalForm, noBrokerAttestation: e.target.checked })
              }
              className="w-4 h-4 mt-0.5 accent-[#5B1F31]"
            />
            <span>I confirm I am the real owner/landlord and not a broker or sub-leaser.</span>
          </label>

          {formErr && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              {formErr}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn-rental py-3 px-6">
            {busy ? 'Submitting…' : 'Submit Rental for Admin Verification'}
          </button>
        </form>
      )}

      {tab === 'inquiries' && (
        <div className="space-y-3">
          {inquiries.length === 0 ? (
            <div className="card p-10 text-center text-sm text-stone-500">
              <MessageSquare size={26} className="mx-auto text-stone-300 mb-2" />
              No direct buyer or tenant inquiries yet.
            </div>
          ) : (
            inquiries.map((inq) => (
              <div key={inq.id} className="card p-5 space-y-2.5">
                <div className="flex flex-wrap justify-between gap-2 text-xs text-stone-500">
                  <span>
                    <strong className="text-[#261314]">{inq.requesterName}</strong> (
                    {inq.requesterPhone} · {inq.requesterEmail})
                  </span>
                  <span className="capitalize font-semibold bg-stone-100 px-2.5 py-0.5 rounded-full">
                    {inq.inquiryType.replace('_', ' ')} · {inq.status}
                  </span>
                </div>
                <p className="font-semibold text-sm text-[#261314]">
                  {inq.listingTitle} ({inq.listingArea}, {inq.listingCity})
                </p>
                <p className="text-sm text-stone-700">{inq.message}</p>
                {inq.ownerReply && (
                  <p className="text-xs bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-emerald-900">
                    <strong>Your reply:</strong> {inq.ownerReply}
                  </p>
                )}
                <div className="flex gap-2 pt-1">
                  <input
                    value={replyMap[inq.id] || ''}
                    onChange={(e) => setReplyMap((m) => ({ ...m, [inq.id]: e.target.value }))}
                    placeholder="Write a direct reply…"
                    className="input !mt-0 flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => sendReply(inq.id)}
                    className="btn-primary !py-2 shrink-0"
                  >
                    Reply
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
