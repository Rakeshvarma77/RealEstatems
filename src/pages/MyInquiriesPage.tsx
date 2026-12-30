import { useEffect, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import type { InquiryRecord } from '../../shared/types';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function MyInquiriesPage({ onRequireAuth }: { onRequireAuth: () => void }) {
  const { user } = useAuth();
  const [items, setItems] = useState<InquiryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    api
      .sentInquiries()
      .then((res) => setItems(res.inquiries))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [user]);

  if (!user) {
    return (
      <div className="card p-10 text-center space-y-3 max-w-lg mx-auto">
        <MessageSquare size={28} className="mx-auto text-[#790B13]" />
        <h2 className="font-display text-2xl font-semibold">Your Direct Inquiries</h2>
        <p className="text-sm text-stone-600">
          Sign in to track messages and visit requests sent directly to property owners.
        </p>
        <button type="button" onClick={onRequireAuth} className="btn-primary">
          Sign In
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E6D3B8] pb-4">
        <p className="text-xs font-bold uppercase tracking-wider text-[#790B13]">Direct Contact</p>
        <h1 className="font-display text-3xl font-semibold text-[#261314] mt-1">
          My Sent Inquiries &amp; Visit Requests
        </h1>
      </div>

      {loading ? (
        <div className="card p-8 text-center text-sm text-stone-500">Loading…</div>
      ) : items.length === 0 ? (
        <div className="card p-10 text-center text-sm text-stone-500">
          You haven&apos;t sent any inquiries yet.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((inq) => (
            <div key={inq.id} className="card p-5 space-y-2">
              <div className="flex flex-wrap justify-between gap-2 text-xs text-stone-500">
                <span className="uppercase font-bold text-[#790B13]">
                  {inq.listingKind} · {inq.inquiryType.replace('_', ' ')}
                </span>
                <span className="capitalize font-semibold bg-stone-100 px-2.5 py-0.5 rounded-full">
                  {inq.status}
                </span>
              </div>
              <h3 className="font-semibold text-base text-[#261314]">{inq.listingTitle}</h3>
              <p className="text-xs text-stone-500">
                Owner: {inq.ownerName} · {inq.listingArea}, {inq.listingCity}
                {inq.preferredVisitDate ? ` · Requested visit: ${inq.preferredVisitDate}` : ''}
              </p>
              <p className="text-sm text-stone-700">{inq.message}</p>
              {inq.ownerReply && (
                <p className="text-xs bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-emerald-900">
                  <strong>Owner reply:</strong> {inq.ownerReply}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
