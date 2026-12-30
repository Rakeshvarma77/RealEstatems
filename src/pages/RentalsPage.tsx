import { useEffect, useState } from 'react';
import { BadgeCheck, GraduationCap, LayoutGrid, Map as MapIcon, MapPin, MessageSquare, Search, X } from 'lucide-react';
import type { RentalListingPublic } from '../../shared/types';
import { api, fmtINR } from '../api/client';
import { RentalSplitCalculator } from '../components/Calculators';
import { InquiryModal } from '../components/InquiryModal';
import { PropertyMap } from '../components/PropertyMap';

export function RentalsPage({
  onToast,
  onRequireAuth,
}: {
  onToast: (msg: string) => void;
  onRequireAuth: () => void;
}) {
  const [items, setItems] = useState<RentalListingPublic[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const [sharingOption, setSharingOption] = useState('');
  const [minRooms, setMinRooms] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [genderPreference, setGenderPreference] = useState('');
  const [messOnly, setMessOnly] = useState(false);
  const [sort, setSort] = useState('newest');

  const [selected, setSelected] = useState<RentalListingPublic | null>(null);
  const [inquiryTarget, setInquiryTarget] = useState<RentalListingPublic | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid');

  const loadRentals = async (override?: Record<string, string | boolean | undefined>) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.rentals(
        override ?? {
          q: q || undefined,
          city: city || undefined,
          area: area || undefined,
          sharingOption: sharingOption || undefined,
          minRooms: minRooms || undefined,
          maxBudget: maxBudget || undefined,
          genderPreference: genderPreference || undefined,
          messIncluded: messOnly ? true : undefined,
          sort,
        },
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load rentals');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRentals();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, messOnly]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6D3B8] pb-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#5B1F31]">
            Side 2 · Verified Rentals for Everyone
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#261314] mt-1">
            Verified Rooms &amp; Shared Flats
          </h1>
          <p className="text-sm text-stone-500 mt-1">
            Zero fake rentals and zero brokerage. Every owner passed admin document approval
            before listing.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-xl border border-[#E6D3B8] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-[#5B1F31] text-white'
                  : 'text-stone-600 hover:text-[#261314]'
              }`}
            >
              <LayoutGrid size={13} /> List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === 'map'
                  ? 'bg-[#5B1F31] text-white'
                  : 'text-stone-600 hover:text-[#261314]'
              }`}
            >
              <MapIcon size={13} /> Map View
            </button>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#5B1F31]/10 text-[#5B1F31] ring-1 ring-[#5B1F31]/25 px-3 py-1 text-xs font-bold">
            <BadgeCheck size={14} /> {total} Approved Rental{total === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadRentals();
        }}
        className="card p-4 sm:p-5 space-y-3"
      >
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block">
            <span className="lbl">Search Area / Landmark / Hub</span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="e.g. Symbiosis, ITPL, Metro…"
              className="input"
            />
          </label>
          <label className="block">
            <span className="lbl">City</span>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Pune, Bengaluru, Noida"
              className="input"
            />
          </label>
          <label className="block">
            <span className="lbl">Area</span>
            <input
              value={area}
              onChange={(e) => setArea(e.target.value)}
              placeholder="e.g. Hinjewadi, Sector 62"
              className="input"
            />
          </label>
          <label className="block">
            <span className="lbl">Sharing Option</span>
            <select
              value={sharingOption}
              onChange={(e) => setSharingOption(e.target.value)}
              className="input"
            >
              <option value="">All Sharing Types</option>
              <option value="single">Single Room</option>
              <option value="double">Double Sharing</option>
              <option value="triple">Triple Sharing</option>
              <option value="quad_dorm">4-Sharing / Dorm</option>
              <option value="shared_flat">Shared Flat</option>
            </select>
          </label>
          <label className="block">
            <span className="lbl">Min Rooms</span>
            <input
              type="number"
              min={1}
              value={minRooms}
              onChange={(e) => setMinRooms(e.target.value)}
              placeholder="e.g. 1"
              className="input"
            />
          </label>
          <label className="block">
            <span className="lbl">Max Monthly Rent (₹)</span>
            <input
              type="number"
              min={0}
              value={maxBudget}
              onChange={(e) => setMaxBudget(e.target.value)}
              placeholder="e.g. 10000"
              className="input"
            />
          </label>
          <label className="block">
            <span className="lbl">Gender Preference</span>
            <select
              value={genderPreference}
              onChange={(e) => setGenderPreference(e.target.value)}
              className="input"
            >
              <option value="">Any</option>
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
            </select>
          </label>
          <label className="block">
            <span className="lbl">Sort By</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="input">
              <option value="newest">Newest Verified</option>
              <option value="rent_asc">Rent: Low to High</option>
              <option value="rent_desc">Rent: High to Low</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button type="submit" className="btn-rental">
            <Search size={15} /> Search Verified Rentals
          </button>
          <label className="inline-flex items-center gap-2 text-sm font-medium text-stone-700 cursor-pointer">
            <input
              type="checkbox"
              checked={messOnly}
              onChange={(e) => setMessOnly(e.target.checked)}
              className="w-4 h-4 accent-[#5B1F31]"
            />
            Mess / food included only
          </label>
          <button
            type="button"
            onClick={() => {
              setQ('');
              setCity('');
              setArea('');
              setSharingOption('');
              setMinRooms('');
              setMaxBudget('');
              setGenderPreference('');
              setMessOnly(false);
              setSort('newest');
              loadRentals({ sort: 'newest' });
            }}
            className="btn-secondary ml-auto"
          >
            Reset
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card p-10 text-center text-sm text-stone-500">
          Loading verified rental listings…
        </div>
      ) : items.length === 0 ? (
        <div className="card p-12 text-center space-y-2">
          <GraduationCap size={28} className="mx-auto text-stone-300" />
          <p className="font-semibold text-[#261314]">No approved rentals match your filters</p>
          <p className="text-sm text-stone-500">Try widening your city or budget range.</p>
        </div>
      ) : viewMode === 'map' ? (
        <PropertyMap
          accent="rental"
          items={items
            .filter(
              (item): item is RentalListingPublic & { latitude: number; longitude: number } =>
                typeof item.latitude === 'number' && typeof item.longitude === 'number',
            )
            .map((item) => ({
              id: item.id,
              title: item.title,
              subtitle: `${item.area}, ${item.city} · ${item.sharingOption.replace('_', ' ')}`,
              priceLabel: `${fmtINR(item.monthlyRent)}/mo`,
              latitude: item.latitude,
              longitude: item.longitude,
              accent: 'rental',
            }))}
          onSelect={(id) => {
            const match = items.find((i) => i.id === id);
            if (match) setSelected(match);
          }}
        />
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((item) => (
            <article key={item.id} className="card p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#5B1F31]/10 text-[#5B1F31] ring-1 ring-[#5B1F31]/25 px-2.5 py-0.5 text-[11px] font-bold">
                    <BadgeCheck size={12} /> Verified Owner
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-wider bg-stone-100 text-stone-700 px-2.5 py-0.5 rounded-full">
                    {item.sharingOption.replace('_', ' ')}
                  </span>
                </div>

                <h3
                  onClick={() => setSelected(item)}
                  className="font-display text-lg font-semibold text-[#261314] mt-3 cursor-pointer hover:text-[#5B1F31] leading-snug"
                >
                  {item.title}
                </h3>
                <p className="text-xs text-stone-500 flex items-center gap-1 mt-1">
                  <MapPin size={13} className="text-[#5B1F31]" />
                  {item.area}, {item.city}
                  {item.nearbyHub ? ` · near ${item.nearbyHub}` : ''}
                </p>

                <div className="flex items-baseline justify-between mt-4">
                  <p className="text-2xl font-extrabold text-[#5B1F31] tabular-nums">
                    {fmtINR(item.monthlyRent)}
                    <span className="text-xs font-medium text-stone-500">
                      /{item.rentBasis === 'per_bed' ? 'bed' : 'room'}
                    </span>
                  </p>
                  <p className="text-xs text-stone-500 tabular-nums">
                    Deposit {fmtINR(item.securityDeposit)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5 mt-3">
                  <span className="text-[11px] bg-stone-100 text-stone-700 px-2 py-0.5 rounded-full capitalize">
                    {item.genderPreference}
                  </span>
                  <span className="text-[11px] bg-stone-100 text-stone-700 px-2 py-0.5 rounded-full">
                    {item.roomCount} room{item.roomCount === 1 ? '' : 's'} · max{' '}
                    {item.maxOccupants}
                  </span>
                  {item.messIncluded && (
                    <span className="text-[11px] bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded-full font-semibold">
                      Mess Included
                    </span>
                  )}
                </div>

                <p className="text-xs text-stone-500 mt-3 line-clamp-2">{item.description}</p>
              </div>

              <div className="flex gap-2 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setSelected(item)}
                  className="btn-secondary flex-1 !py-2 !text-xs"
                >
                  Details &amp; Split Calc
                </button>
                <button
                  type="button"
                  onClick={() => setInquiryTarget(item)}
                  className="btn-rental !py-2 !px-3.5 !text-xs"
                >
                  <MessageSquare size={14} /> Contact
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {selected && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setSelected(null)}
        >
          <div
            className="card max-w-4xl w-full p-6 sm:p-7 my-auto max-h-[90vh] overflow-y-auto relative space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="absolute top-4 right-4 w-9 h-9 rounded-full bg-stone-100 grid place-items-center text-stone-600 hover:bg-stone-200 cursor-pointer"
            >
              <X size={17} />
            </button>

            <div className="pr-10">
              <div className="flex flex-wrap gap-2 items-center">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#5B1F31]/10 text-[#5B1F31] ring-1 ring-[#5B1F31]/25 px-3 py-1 text-xs font-bold">
                  <BadgeCheck size={14} /> Owner Proof Verified ({selected.ownershipProofType})
                </span>
                <span className="text-xs font-semibold bg-stone-100 px-2.5 py-1 rounded-full capitalize">
                  {selected.furnishedStatus.replace('_', ' ')}
                </span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#261314] mt-2">
                {selected.title}
              </h2>
              <p className="text-sm text-stone-500 mt-1 flex items-center gap-1.5">
                <MapPin size={14} className="text-[#5B1F31]" />
                {selected.addressLine}, {selected.area}, {selected.city}
                {selected.nearbyHub ? ` · near ${selected.nearbyHub}` : ''}
              </p>
              <p className="text-sm text-stone-600 mt-3 leading-relaxed">{selected.description}</p>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {selected.amenities.map((a) => (
                  <span
                    key={a}
                    className="text-xs bg-indigo-50 text-[#5B1F31] px-2.5 py-1 rounded-full font-medium"
                  >
                    {a}
                  </span>
                ))}
              </div>
            </div>

            <RentalSplitCalculator
              initialRent={selected.monthlyRent}
              initialBasis={selected.rentBasis}
              initialSharers={selected.maxOccupants}
              initialUtilities={selected.utilitiesMonthly}
              initialMessIncluded={selected.messIncluded}
              initialMessFee={selected.messFeeMonthly}
              initialDeposit={selected.securityDeposit}
            />

            <div className="flex gap-3 pt-2 border-t border-[#E6D3B8]">
              <button
                type="button"
                onClick={() => {
                  const target = selected;
                  setSelected(null);
                  setInquiryTarget(target);
                }}
                className="btn-rental flex-1 py-3"
              >
                <MessageSquare size={16} /> Contact Owner ({selected.ownerName}) / Book Visit
              </button>
            </div>
          </div>
        </div>
      )}

      {inquiryTarget && (
        <InquiryModal
          listingKind="rental"
          listingId={inquiryTarget.id}
          listingTitle={inquiryTarget.title}
          onClose={() => setInquiryTarget(null)}
          onSent={onToast}
          onRequireAuth={() => {
            setInquiryTarget(null);
            onRequireAuth();
          }}
        />
      )}
    </div>
  );
}

export function RentalCalculatorPage() {
  return (
    <div className="space-y-6">
      <div className="border-b border-[#E6D3B8] pb-4">
        <p className="text-xs font-bold uppercase tracking-wider text-[#5B1F31]">
          Rental Budget Tool
        </p>
        <h1 className="font-display text-3xl font-semibold text-[#261314] mt-1">
          Rental Budget &amp; Sharing Split Calculator
        </h1>
        <p className="text-sm text-stone-500 mt-1">
          Split room rent, utilities, mess fees, and security deposit equally with roommates before
          you move in.
        </p>
      </div>
      <RentalSplitCalculator />
    </div>
  );
}
