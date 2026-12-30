import { useEffect, useState } from 'react';
import { BadgeCheck, Building2, LayoutGrid, Map as MapIcon, MapPin, MessageSquare, Search, X } from 'lucide-react';
import type { ReferenceRate, SaleListingPublic } from '../../shared/types';
import { api, fmtINR } from '../api/client';
import {
  EmiCalculator,
  RateComparisonCard,
  StampDutyCalculator,
} from '../components/Calculators';
import { InquiryModal } from '../components/InquiryModal';
import { PropertyMap } from '../components/PropertyMap';

export function SalesPage({
  onToast,
  onRequireAuth,
}: {
  onToast: (msg: string) => void;
  onRequireAuth: () => void;
}) {
  const [items, setItems] = useState<SaleListingPublic[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const [propertyType, setPropertyType] = useState('');
  const [propertyCategory, setPropertyCategory] = useState('');
  const [minSize, setMinSize] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [sort, setSort] = useState('newest');

  const [selected, setSelected] = useState<SaleListingPublic | null>(null);
  const [inquiryTarget, setInquiryTarget] = useState<SaleListingPublic | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid');

  const loadSales = async (override?: Record<string, string | undefined>) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.sales(
        override ?? {
          q: q || undefined,
          city: city || undefined,
          area: area || undefined,
          propertyType: propertyType || undefined,
          propertyCategory: propertyCategory || undefined,
          minSizeSqft: minSize || undefined,
          maxBudget: maxBudget || undefined,
          sort,
        },
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load properties');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSales();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6D3B8] pb-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#790B13]">
            Side 1 · Real Estate Sales (Zero Brokers)
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#261314] mt-1">
            Verified Properties &amp; Land for Sale
          </h1>
          <p className="text-sm text-stone-500 mt-1">
            Every listing below passed admin document checks. Compare against market &amp;
            government rates directly.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-xl border border-[#E6D3B8] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-[#790B13] text-white'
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
                  ? 'bg-[#790B13] text-white'
                  : 'text-stone-600 hover:text-[#261314]'
              }`}
            >
              <MapIcon size={13} /> Map View
            </button>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/20 px-3 py-1 text-xs font-bold">
            <BadgeCheck size={14} /> {total} Approved Listing{total === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadSales();
        }}
        className="card p-4 sm:p-5 space-y-3"
      >
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block">
            <span className="lbl">Search Keyword</span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="e.g. Khata, Whitefield, Plot…"
              className="input"
            />
          </label>
          <label className="block">
            <span className="lbl">City</span>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Bengaluru, Pune"
              className="input"
            />
          </label>
          <label className="block">
            <span className="lbl">Area / Locality</span>
            <input
              value={area}
              onChange={(e) => setArea(e.target.value)}
              placeholder="e.g. Whitefield, Hinjewadi"
              className="input"
            />
          </label>
          <label className="block">
            <span className="lbl">Property Type</span>
            <select
              value={propertyType}
              onChange={(e) => setPropertyType(e.target.value)}
              className="input"
            >
              <option value="">All Types</option>
              <option value="1BHK">1BHK</option>
              <option value="2BHK">2BHK</option>
              <option value="3BHK">3BHK</option>
              <option value="4BHK">4BHK</option>
              <option value="villa">Villa</option>
              <option value="plot">Plot</option>
              <option value="land">Land</option>
              <option value="commercial">Commercial</option>
            </select>
          </label>
          <label className="block">
            <span className="lbl">Category</span>
            <select
              value={propertyCategory}
              onChange={(e) => setPropertyCategory(e.target.value)}
              className="input"
            >
              <option value="">Property &amp; Land</option>
              <option value="property">Buildings / Flats</option>
              <option value="land">Plots &amp; Land</option>
            </select>
          </label>
          <label className="block">
            <span className="lbl">Min Size (sq.ft)</span>
            <input
              type="number"
              min={0}
              value={minSize}
              onChange={(e) => setMinSize(e.target.value)}
              placeholder="e.g. 1000"
              className="input"
            />
          </label>
          <label className="block">
            <span className="lbl">Max Budget (₹)</span>
            <input
              type="number"
              min={0}
              value={maxBudget}
              onChange={(e) => setMaxBudget(e.target.value)}
              placeholder="e.g. 12000000"
              className="input"
            />
          </label>
          <label className="block">
            <span className="lbl">Sort By</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="input">
              <option value="newest">Newest Verified</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="ppsf_asc">Lowest Price / sq.ft</option>
              <option value="size_desc">Largest Area</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button type="submit" className="btn-primary">
            <Search size={15} /> Search Verified Properties
          </button>
          <button
            type="button"
            onClick={() => {
              setQ('');
              setCity('');
              setArea('');
              setPropertyType('');
              setPropertyCategory('');
              setMinSize('');
              setMaxBudget('');
              setSort('newest');
              loadSales({ sort: 'newest' });
            }}
            className="btn-secondary"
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
          Loading verified sale listings…
        </div>
      ) : items.length === 0 ? (
        <div className="card p-12 text-center space-y-2">
          <Building2 size={28} className="mx-auto text-stone-300" />
          <p className="font-semibold text-[#261314]">No approved properties match your search</p>
          <p className="text-sm text-stone-500">Try clearing a filter or increasing your budget.</p>
        </div>
      ) : viewMode === 'map' ? (
        <PropertyMap
          accent="sale"
          items={items
            .filter(
              (item): item is SaleListingPublic & { latitude: number; longitude: number } =>
                typeof item.latitude === 'number' && typeof item.longitude === 'number',
            )
            .map((item) => ({
              id: item.id,
              title: item.title,
              subtitle: `${item.area}, ${item.city} · ${item.propertyType}`,
              priceLabel: fmtINR(item.askingPrice),
              latitude: item.latitude,
              longitude: item.longitude,
              accent: 'sale',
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
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/20 px-2.5 py-0.5 text-[11px] font-bold">
                    <BadgeCheck size={12} /> Verified Owner
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-wider bg-stone-100 text-stone-700 px-2.5 py-0.5 rounded-full">
                    {item.propertyType}
                  </span>
                </div>

                <h3
                  onClick={() => setSelected(item)}
                  className="font-display text-lg font-semibold text-[#261314] mt-3 cursor-pointer hover:text-[#790B13] leading-snug"
                >
                  {item.title}
                </h3>
                <p className="text-xs text-stone-500 flex items-center gap-1 mt-1">
                  <MapPin size={13} className="text-[#790B13]" />
                  {item.area}, {item.city}
                </p>

                <div className="flex items-baseline justify-between mt-4">
                  <p className="text-2xl font-extrabold text-[#261314] tabular-nums">
                    {fmtINR(item.askingPrice)}
                  </p>
                  <p className="text-xs font-semibold text-stone-500 tabular-nums">
                    ₹{item.pricePerSqft.toLocaleString('en-IN')}/sq.ft ·{' '}
                    {item.sizeSqft.toLocaleString('en-IN')} sq.ft
                  </p>
                </div>

                {item.rateComparison && (
                  <div className="mt-3 rounded-xl bg-[#FFF0DC] px-3 py-2 text-xs flex items-center justify-between gap-2">
                    <span className="text-stone-600">
                      Market: ₹{item.rateComparison.marketRatePerSqft.toLocaleString('en-IN')}
                    </span>
                    <span
                      className={`font-bold ${
                        item.rateComparison.marketBand === 'below'
                          ? 'text-emerald-700'
                          : item.rateComparison.marketBand === 'near'
                            ? 'text-sky-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {item.rateComparison.marketDeltaPct > 0 ? '+' : ''}
                      {item.rateComparison.marketDeltaPct}% vs market
                    </span>
                  </div>
                )}

                <p className="text-xs text-stone-500 mt-3 line-clamp-2">{item.description}</p>
              </div>

              <div className="flex gap-2 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setSelected(item)}
                  className="btn-secondary flex-1 !py-2 !text-xs"
                >
                  Details &amp; Calculators
                </button>
                <button
                  type="button"
                  onClick={() => setInquiryTarget(item)}
                  className="btn-primary !py-2 !px-3.5 !text-xs"
                >
                  <MessageSquare size={14} /> Contact
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Sale Detail Modal */}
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
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/20 px-3 py-1 text-xs font-bold">
                  <BadgeCheck size={14} /> Document Verified ({selected.ownershipProofType})
                </span>
                <span className="text-xs font-semibold bg-stone-100 px-2.5 py-1 rounded-full">
                  Direct Owner · No Broker
                </span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#261314] mt-2">
                {selected.title}
              </h2>
              <p className="text-sm text-stone-500 mt-1 flex items-center gap-1.5">
                <MapPin size={14} className="text-[#790B13]" />
                {selected.addressLine}, {selected.area}, {selected.city}
              </p>
              <p className="text-3xl font-extrabold text-[#790B13] tabular-nums mt-3">
                {fmtINR(selected.askingPrice)}{' '}
                <span className="text-sm font-medium text-stone-500">
                  (₹{selected.pricePerSqft.toLocaleString('en-IN')}/sq.ft ·{' '}
                  {selected.sizeSqft.toLocaleString('en-IN')} sq.ft)
                </span>
              </p>
              <p className="text-sm text-stone-600 mt-3 leading-relaxed">{selected.description}</p>
              <p className="text-xs text-stone-500 mt-2">
                Raw document numbers are kept private for owner safety and were verified by admin
                {selected.verifiedAt
                  ? ` on ${new Date(selected.verifiedAt).toLocaleDateString('en-IN')}`
                  : ''}
                .
              </p>
            </div>

            {selected.rateComparison && <RateComparisonCard comparison={selected.rateComparison} />}

            <div className="grid gap-4">
              <EmiCalculator initialPrice={selected.askingPrice} />
              <StampDutyCalculator
                initialPrice={selected.askingPrice}
                initialGuidanceValue={
                  selected.rateComparison
                    ? Math.round(selected.sizeSqft * selected.rateComparison.govtCircleRatePerSqft)
                    : Math.round(selected.askingPrice * 0.7)
                }
              />
            </div>

            <div className="flex flex-wrap gap-3 pt-2 border-t border-[#E6D3B8]">
              <button
                type="button"
                onClick={() => {
                  const target = selected;
                  setSelected(null);
                  setInquiryTarget(target);
                }}
                className="btn-primary flex-1 py-3"
              >
                <MessageSquare size={16} /> Contact Owner ({selected.ownerName}) / Request Visit
              </button>
            </div>
          </div>
        </div>
      )}

      {inquiryTarget && (
        <InquiryModal
          listingKind="sale"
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

export function SalesToolsPage() {
  const [rates, setRates] = useState<ReferenceRate[]>([]);

  useEffect(() => {
    api
      .referenceRates()
      .then((res) => setRates(res.rates))
      .catch(() => setRates([]));
  }, []);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E6D3B8] pb-4">
        <p className="text-xs font-bold uppercase tracking-wider text-[#790B13]">
          Buyer Decision Tools
        </p>
        <h1 className="font-display text-3xl font-semibold text-[#261314] mt-1">
          Calculators &amp; Reference Rates
        </h1>
        <p className="text-sm text-stone-500 mt-1">
          Check your monthly EMI, stamp duty &amp; registration estimate, and compare platform
          market rates vs. government circle rates.
        </p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <EmiCalculator />
        <StampDutyCalculator />
      </div>

      <div className="card p-5 space-y-3 min-w-0">
        <div>
          <h2 className="font-semibold text-base text-[#261314]">
            Market &amp; Government Reference Rates (Admin-Managed Reference Data)
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            These figures are clearly labeled platform reference data to help buyers judge price
            fairness.
          </p>
        </div>
        <div className="overflow-x-auto -mx-5 px-5">
          <table className="w-full text-sm text-left min-w-[680px]">
          <thead className="text-[11px] uppercase tracking-wider text-stone-400 border-b border-[#E6D3B8]">
            <tr>
              <th className="py-2 pr-3">City</th>
              <th className="py-2 pr-3">Area</th>
              <th className="py-2 pr-3">Category</th>
              <th className="py-2 pr-3">Market / sq.ft</th>
              <th className="py-2 pr-3">Govt Circle / sq.ft</th>
              <th className="py-2 pr-3">Stamp / Reg</th>
              <th className="py-2">Source Label</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFE1CC]">
            {rates.map((r) => (
              <tr key={r.id}>
                <td className="py-2.5 pr-3 font-semibold">{r.city}</td>
                <td className="py-2.5 pr-3">{r.area}</td>
                <td className="py-2.5 pr-3 capitalize">{r.propertyCategory}</td>
                <td className="py-2.5 pr-3 tabular-nums font-semibold text-[#790B13]">
                  ₹{r.marketRatePerSqft.toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 pr-3 tabular-nums font-semibold">
                  ₹{r.govtCircleRatePerSqft.toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 pr-3 tabular-nums">
                  {r.defaultStampDutyPct}% / {r.defaultRegistrationPct}%
                </td>
                <td className="py-2.5 text-xs text-stone-500">{r.sourceLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
