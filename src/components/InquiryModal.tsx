import { useState } from 'react';
import { Calendar, MessageSquare, X } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function InquiryModal({
  listingKind,
  listingId,
  listingTitle,
  onClose,
  onSent,
  onRequireAuth,
}: {
  listingKind: 'sale' | 'rental';
  listingId: string;
  listingTitle: string;
  onClose: () => void;
  onSent: (msg: string) => void;
  onRequireAuth: () => void;
}) {
  const { user } = useAuth();
  const [inquiryType, setInquiryType] = useState<'inquiry' | 'visit_request'>('inquiry');
  const [message, setMessage] = useState('');
  const [date, setDate] = useState('');
  const [slot, setSlot] = useState('11:00 AM - 12:00 PM');
  const [visitMode, setVisitMode] = useState<'in_person' | 'video'>('in_person');
  const [occupantCount, setOccupantCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setErr('');
    setBusy(true);
    try {
      await api.createInquiry({
        listingKind,
        listingId,
        inquiryType,
        message,
        ...(inquiryType === 'visit_request' && date
          ? { preferredVisitDate: date, preferredVisitSlot: slot, visitMode }
          : {}),
        ...(listingKind === 'rental' ? { occupantCount } : {}),
      });
      onSent(
        inquiryType === 'visit_request'
          ? 'Direct visit request sent to the owner!'
          : 'Direct message sent to the owner!',
      );
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not send request');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="card max-w-lg w-full p-6 relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-stone-100 grid place-items-center text-stone-500 hover:bg-stone-200 cursor-pointer"
        >
          <X size={16} />
        </button>

        <p className="text-[11px] font-bold uppercase tracking-wider text-[#790B13]">
          Direct Owner Contact · Zero Broker
        </p>
        <h3 className="font-display text-xl font-semibold text-[#261314] mt-1 pr-8">
          {listingTitle}
        </h3>

        <div className="grid grid-cols-2 gap-1.5 bg-stone-100 rounded-xl p-1 mt-4">
          <button
            type="button"
            onClick={() => setInquiryType('inquiry')}
            className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              inquiryType === 'inquiry' ? 'bg-white text-[#261314] shadow-xs' : 'text-stone-500'
            }`}
          >
            <MessageSquare size={14} /> Direct Message
          </button>
          <button
            type="button"
            onClick={() => setInquiryType('visit_request')}
            className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              inquiryType === 'visit_request'
                ? 'bg-white text-[#261314] shadow-xs'
                : 'text-stone-500'
            }`}
          >
            <Calendar size={14} /> Request Visit
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 mt-4">
          {inquiryType === 'visit_request' && (
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="block">
                <span className="lbl">Date</span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="lbl">Time Slot</span>
                <select value={slot} onChange={(e) => setSlot(e.target.value)} className="input">
                  <option>10:00 AM - 11:00 AM</option>
                  <option>11:00 AM - 12:00 PM</option>
                  <option>02:00 PM - 03:00 PM</option>
                  <option>04:00 PM - 05:00 PM</option>
                  <option>06:00 PM - 07:00 PM</option>
                </select>
              </label>
              <label className="block">
                <span className="lbl">Mode</span>
                <select
                  value={visitMode}
                  onChange={(e) => setVisitMode(e.target.value as 'in_person' | 'video')}
                  className="input"
                >
                  <option value="in_person">In Person</option>
                  <option value="video">Video Call</option>
                </select>
              </label>
            </div>
          )}

          {listingKind === 'rental' && (
            <label className="block">
              <span className="lbl">Number of Occupants</span>
              <input
                type="number"
                min={1}
                max={12}
                value={occupantCount}
                onChange={(e) => setOccupantCount(Math.max(1, Number(e.target.value) || 1))}
                className="input"
              />
            </label>
          )}

          <label className="block">
            <span className="lbl">Your Message to the Owner</span>
            <textarea
              required
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="input"
              placeholder={
                listingKind === 'sale'
                  ? 'Ask about documents, exact location, price flexibility, or visit timing…'
                  : 'Introduce yourself, your preferred move-in date, and number of occupants…'
              }
            />
          </label>

          {err && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {err}
            </p>
          )}

          {!user ? (
            <button type="button" onClick={onRequireAuth} className="btn-primary w-full py-3">
              Sign in to contact owner directly
            </button>
          ) : (
            <button
              type="submit"
              disabled={busy}
              className={`${listingKind === 'rental' ? 'btn-rental' : 'btn-primary'} w-full py-3`}
            >
              {busy
                ? 'Sending…'
                : inquiryType === 'visit_request'
                  ? 'Send Visit Request'
                  : 'Send Direct Message'}
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
