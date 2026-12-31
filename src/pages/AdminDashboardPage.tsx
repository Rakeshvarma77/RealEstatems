import { useEffect, useState } from 'react';
import { Check, ShieldCheck, Trash2, X } from 'lucide-react';
import type {
  AdminAuditLogRecord,
  ReferenceRate,
  RentalListingPrivate,
  SaleListingPrivate,
} from '../../shared/types';
import { api, fmtINR } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function AdminDashboardPage({
  onToast,
  onRequireAuth,
}: {
  onToast: (msg: string) => void;
  onRequireAuth: () => void;
}) {
  const { user } = useAuth();
  const [tab, setTab] = useState<'queue' | 'rates' | 'logs'>('queue');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [sales, setSales] = useState<SaleListingPrivate[]>([]);
  const [rentals, setRentals] = useState<RentalListingPrivate[]>([]);
  const [rates, setRates] = useState<ReferenceRate[]>([]);
  const [logs, setLogs] = useState<AdminAuditLogRecord[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const [rateForm, setRateForm] = useState({
    city: '',
    area: '',
    propertyCategory: 'residential',
    marketRatePerSqft: '',
    govtCircleRatePerSqft: '',
    defaultStampDutyPct: '5',
    defaultRegistrationPct: '1',
    sourceLabel: 'Platform Admin Reference Update',
  });

  const loadAll = async () => {
    if (!user || user.role !== 'admin') return;
    try {
      const [qRes, rRes, lRes] = await Promise.all([
        api.adminListings({ status: statusFilter || undefined }),
        api.referenceRates(),
        api.auditLogs(),
      ]);
      setSales(qRes.sales);
      setRentals(qRes.rentals);
      setRates(rRes.rates);
      setLogs(lRes.logs);
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to load admin console');
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role, statusFilter]);

  if (!user || user.role !== 'admin') {
    return (
      <div className="card p-10 text-center space-y-3 max-w-lg mx-auto">
        <ShieldCheck size={30} className="mx-auto text-[#790B13]" />
        <h2 className="font-display text-2xl font-semibold">Admin Verification Console</h2>
        <p className="text-sm text-stone-600">
          Only administrators can inspect private ownership documents, approve/reject listings, and
          manage market &amp; government reference rates.
        </p>
        <button type="button" onClick={onRequireAuth} className="btn-primary">
          Sign in as Admin
        </button>
      </div>
    );
  }

  const review = async (kind: 'sale' | 'rental', id: string, decision: 'approved' | 'rejected') => {
    const rejectionReason = (reasons[id] || '').trim();
    if (decision === 'rejected' && rejectionReason.length < 3) {
      onToast('Please enter a short rejection reason first.');
      return;
    }
    try {
      await api.verifyListing(kind, id, {
        decision,
        ...(decision === 'rejected' ? { rejectionReason } : { adminNotes: 'Verified by admin' }),
      });
      onToast(`Listing ${decision}.`);
      await loadAll();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Could not update listing');
    }
  };

  const addRate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createReferenceRate({
        ...rateForm,
        marketRatePerSqft: Number(rateForm.marketRatePerSqft),
        govtCircleRatePerSqft: Number(rateForm.govtCircleRatePerSqft),
        defaultStampDutyPct: Number(rateForm.defaultStampDutyPct),
        defaultRegistrationPct: Number(rateForm.defaultRegistrationPct),
      });
      onToast('Reference rate saved.');
      setRateForm({
        ...rateForm,
        city: '',
        area: '',
        marketRatePerSqft: '',
        govtCircleRatePerSqft: '',
      });
      await loadAll();
    } catch (ex) {
      onToast(ex instanceof Error ? ex.message : 'Failed to save reference rate');
    }
  };

  const deleteRate = async (id: string) => {
    try {
      await api.deleteReferenceRate(id);
      onToast('Reference rate deleted.');
      await loadAll();
    } catch (ex) {
      onToast(ex instanceof Error ? ex.message : 'Failed to delete reference rate');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E6D3B8] pb-4">
        <p className="text-xs font-bold uppercase tracking-wider text-[#790B13]">
          Internal Verification &amp; Reference Data
        </p>
        <h1 className="font-display text-3xl font-semibold text-[#261314] mt-1">
          Admin Console
        </h1>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['queue', `Verification Queue (${sales.length + rentals.length})`],
            ['rates', `Reference Rates (${rates.length})`],
            ['logs', `Audit Logs (${logs.length})`],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
              tab === k ? 'bg-[#261314] text-white' : 'bg-white border border-[#E6D3B8]'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === 'queue' && (
        <div className="space-y-4">
          <div className="flex gap-2">
            {['pending', 'approved', 'rejected', ''].map((s) => (
              <button
                key={s || 'all'}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold capitalize cursor-pointer ${
                  statusFilter === s
                    ? 'bg-[#790B13] text-white'
                    : 'bg-white border border-[#E6D3B8] text-stone-600'
                }`}
              >
                {s || 'All'}
              </button>
            ))}
          </div>

          {sales.length + rentals.length === 0 && (
            <div className="card p-10 text-center text-sm text-stone-500">
              No listings in this verification state.
            </div>
          )}

          {[
            ...sales.map((s) => ({ kind: 'sale' as const, item: s })),
            ...rentals.map((r) => ({ kind: 'rental' as const, item: r })),
          ].map(({ kind, item }) => (
            <div key={item.id} className="card p-5 space-y-3">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                      kind === 'sale'
                        ? 'bg-emerald-50 text-[#790B13]'
                        : 'bg-indigo-50 text-[#5B1F31]'
                    }`}
                  >
                    {kind} · {item.verificationStatus}
                  </span>
                  <h3 className="font-semibold text-base text-[#261314] mt-1">{item.title}</h3>
                  <p className="text-xs text-stone-500">
                    Owner: {item.ownerName} · {item.area}, {item.city} ·{' '}
                    {kind === 'sale'
                      ? fmtINR((item as SaleListingPrivate).askingPrice)
                      : `${fmtINR((item as RentalListingPrivate).monthlyRent)}/mo`}
                  </p>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-2.5 bg-[#FFF0DC] rounded-xl p-3 text-xs">
                <div>
                  <span className="lbl">Document Number</span>
                  <div className="flex items-center gap-2 mt-0.5">
                    <p className="font-mono font-semibold truncate">{item.documentNumber}</p>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(item.documentNumber).catch(() => {});
                        onToast(`Copied document number: ${item.documentNumber}`);
                      }}
                      className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-white border border-[#DFC9AC] text-[#790B13] hover:bg-[#790B13] hover:text-white transition cursor-pointer shrink-0"
                    >
                      Copy
                    </button>
                  </div>
                </div>
                <div>
                  <span className="lbl">Ownership Proof ({item.ownershipProofType})</span>
                  <p className="font-mono font-semibold mt-0.5">{item.ownershipProofRef}</p>
                </div>
                <div>
                  <span className="lbl">Address Proof Ref</span>
                  <p className="font-mono font-semibold mt-0.5">{item.addressProofRef}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="font-bold uppercase tracking-wider text-stone-500">
                  Verify on AP Govt Portals:
                </span>
                <a
                  href="https://meebhoomi.ap.gov.in/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DFC9AC] bg-white px-2.5 py-1 font-semibold text-[#790B13] hover:bg-[#FFF0DC] transition"
                >
                  MeeBhoomi AP ↗
                </a>
                <a
                  href="https://registration.ap.gov.in/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DFC9AC] bg-white px-2.5 py-1 font-semibold text-[#790B13] hover:bg-[#FFF0DC] transition"
                >
                  IGRS AP (EC / Deed) ↗
                </a>
                <a
                  href="https://cdma.ap.gov.in/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DFC9AC] bg-white px-2.5 py-1 font-semibold text-[#5B1F31] hover:bg-[#FFF0DC] transition"
                >
                  CDMA AP (Property Tax) ↗
                </a>
              </div>

              {item.autoVerification && (
                <div
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                    item.autoVerification.status === 'passed'
                      ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
                      : item.autoVerification.status === 'failed'
                        ? 'bg-rose-50/80 border-rose-200 text-rose-900'
                        : 'bg-amber-50/80 border-amber-200 text-amber-900'
                  }`}
                >
                  <p className="font-bold">{item.autoVerification.summary}</p>
                  <div className="flex flex-wrap gap-2">
                    {item.autoVerification.checks.map((c) => (
                      <span
                        key={c.code}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          c.passed
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                        title={c.detail}
                      >
                        {c.passed ? '✓' : '!'} {c.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {item.media && item.media.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {item.media.map((m) => (
                    <a
                      key={m.id}
                      href={m.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#DFC9AC] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#261314] hover:bg-[#FFF0DC] transition"
                    >
                      {m.mediaType === 'photo'
                        ? `Photo: ${m.originalName}`
                        : m.mediaType === 'ownership_proof'
                          ? `View Ownership Proof (${m.originalName})`
                          : `View Address Proof (${m.originalName})`}
                    </a>
                  ))}
                </div>
              )}

              {item.verificationStatus === 'pending' && (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={reasons[item.id] || ''}
                    onChange={(e) => setReasons((r) => ({ ...r, [item.id]: e.target.value }))}
                    placeholder="Rejection reason (required if rejecting)…"
                    className="input !mt-0 flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => review(kind, item.id, 'approved')}
                    className="btn-primary !py-2 shrink-0"
                  >
                    <Check size={15} /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => review(kind, item.id, 'rejected')}
                    className="inline-flex items-center justify-center gap-1.5 bg-rose-600 text-white font-semibold text-sm px-4 py-2 rounded-xl hover:bg-rose-700 cursor-pointer shrink-0"
                  >
                    <X size={15} /> Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'rates' && (
        <div className="space-y-5">
          <form onSubmit={addRate} className="card p-5 space-y-3">
            <h3 className="font-semibold text-base">Add / Update Reference Rate</h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                required
                placeholder="City"
                value={rateForm.city}
                onChange={(e) => setRateForm({ ...rateForm, city: e.target.value })}
                className="input"
              />
              <input
                required
                placeholder="Area (or ALL)"
                value={rateForm.area}
                onChange={(e) => setRateForm({ ...rateForm, area: e.target.value })}
                className="input"
              />
              <select
                value={rateForm.propertyCategory}
                onChange={(e) => setRateForm({ ...rateForm, propertyCategory: e.target.value })}
                className="input"
              >
                <option value="residential">Residential</option>
                <option value="land">Land</option>
              </select>
              <input
                required
                type="number"
                placeholder="Market ₹/sq.ft"
                value={rateForm.marketRatePerSqft}
                onChange={(e) => setRateForm({ ...rateForm, marketRatePerSqft: e.target.value })}
                className="input"
              />
              <input
                required
                type="number"
                placeholder="Govt Circle ₹/sq.ft"
                value={rateForm.govtCircleRatePerSqft}
                onChange={(e) =>
                  setRateForm({ ...rateForm, govtCircleRatePerSqft: e.target.value })
                }
                className="input"
              />
              <input
                required
                placeholder="Source Label"
                value={rateForm.sourceLabel}
                onChange={(e) => setRateForm({ ...rateForm, sourceLabel: e.target.value })}
                className="input sm:col-span-2"
              />
              <button type="submit" className="btn-primary mt-1">
                Save Rate
              </button>
            </div>
          </form>

          <div className="card p-5 min-w-0">
            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-sm text-left min-w-[640px]">
              <thead className="text-[11px] uppercase text-stone-400 border-b border-[#E6D3B8]">
                <tr>
                  <th className="py-2 pr-3">City</th>
                  <th className="py-2 pr-3">Area</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Market</th>
                  <th className="py-2 pr-3">Govt</th>
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE1CC]">
                {rates.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 font-semibold max-w-[160px] truncate" title={r.city}>{r.city}</td>
                    <td className="py-2 pr-3 max-w-[160px] truncate" title={r.area}>{r.area}</td>
                    <td className="py-2 pr-3 capitalize">{r.propertyCategory}</td>
                    <td className="py-2 pr-3 tabular-nums">₹{r.marketRatePerSqft}</td>
                    <td className="py-2 pr-3 tabular-nums">₹{r.govtCircleRatePerSqft}</td>
                    <td className="py-2 pr-3 text-xs text-stone-500 max-w-[200px] truncate" title={r.sourceLabel}>{r.sourceLabel}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => deleteRate(r.id)}
                        className="text-stone-400 hover:text-rose-600 cursor-pointer"
                        title="Delete rate"
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="card p-5 space-y-2.5">
          {logs.map((l) => (
            <div
              key={l.id}
              className="flex flex-wrap justify-between gap-2 text-xs border-b border-stone-100 pb-2"
            >
              <span>
                <strong className="uppercase text-[#790B13]">{l.action}</strong> on {l.targetType}{' '}
                <span className="font-mono text-stone-500">{l.targetId.slice(0, 8)}</span>
                {l.notes ? ` — ${l.notes}` : ''}
              </span>
              <span className="text-stone-400">
                {new Date(l.createdAt).toLocaleString('en-IN')}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
