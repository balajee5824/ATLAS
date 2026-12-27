import React, { useEffect, useState } from 'react';

interface ContactModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const INITIAL_FORM = {
  name: '',
  email: '',
  company: '',
  region: 'Singapore',
  message: '',
};

export const ContactModal: React.FC<ContactModalProps> = ({ isOpen, onClose }) => {
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [ticketId, setTicketId] = useState<string | null>(null);

  const handleClose = () => {
    setFormData(INITIAL_FORM);
    setError(null);
    setSubmitted(false);
    setTicketId(null);
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.email.trim()) {
      setError('Please enter your name and 1CloudHub email.');
      return;
    }
    if (formData.message.trim().length < 5) {
      setError('Please describe your support request (at least 5 characters).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || 'Unable to submit support request right now.');
      }
      setTicketId(typeof payload.ticketId === 'string' ? payload.ticketId : null);
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit support request right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="1CH ATLAS Help & Support"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto"
    >
      <div className="relative w-full max-w-lg atlas-modal-scroll my-auto bg-[#f8f6f6] rounded-3xl p-5 sm:p-8 border border-black/10 shadow-2xl text-black">
        {/* Close Button */}
        <button
          onClick={handleClose}
          className="absolute top-4 right-4 sm:top-5 sm:right-5 w-10 h-10 sm:w-8 sm:h-8 rounded-full bg-black/5 hover:bg-black/10 flex items-center justify-center text-neutral-600 hover:text-black cursor-pointer transition-colors"
          aria-label="Close dialog"
        >
          ✕
        </button>

        {!submitted ? (
          <div>
            <div className="mb-6 pr-8">
              <span className="text-xs uppercase tracking-wider text-neutral-500 font-mono-identia">
                Internal Support
              </span>
              <h3 className="text-2xl font-medium tracking-tight text-black mt-1">
                1CH ATLAS Help &amp; Support
              </h3>
              <p className="text-xs sm:text-sm text-neutral-600 mt-1 leading-relaxed">
                Reach the 1CloudHub IT &amp; Knowledge Operations team for connector requests, access permissions, or governance assistance.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 text-xs sm:text-sm">
              {error && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                  {error}
                </div>
              )}

              <div>
                <label className="block font-medium mb-1.5 text-neutral-700">Your Name *</label>
                <input
                  type="text"
                  required
                  placeholder="Iyda Mol"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-black/15 focus:outline-none focus:border-black transition-colors"
                />
              </div>

              <div>
                <label className="block font-medium mb-1.5 text-neutral-700">1CloudHub Email *</label>
                <input
                  type="email"
                  required
                  placeholder="iyda@1cloudhub.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-black/15 focus:outline-none focus:border-black transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1.5 text-neutral-700">Team / Department</label>
                  <input
                    type="text"
                    placeholder="Cloud Engineering"
                    value={formData.company}
                    onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-black/15 focus:outline-none focus:border-black transition-colors"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1.5 text-neutral-700">1CloudHub Office</label>
                  <select
                    value={formData.region}
                    onChange={(e) => setFormData({ ...formData, region: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-black/15 focus:outline-none focus:border-black transition-colors"
                  >
                    <option value="Singapore">Singapore</option>
                    <option value="Philippines">Philippines</option>
                    <option value="Malaysia">Malaysia</option>
                    <option value="Indonesia">Indonesia</option>
                    <option value="India">India</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1.5 text-neutral-700">How can we help? *</label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  placeholder="Describe the access request, connector issue, or document governance question..."
                  value={formData.message}
                  onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-black/15 focus:outline-none focus:border-black transition-colors resize-none"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 rounded-full bg-black text-white font-medium hover:bg-neutral-800 disabled:opacity-60 transition-colors cursor-pointer shadow-md"
                >
                  {submitting ? 'Submitting...' : 'Submit Support Request'}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="text-center py-8 space-y-4">
            <div className="w-12 h-12 rounded-full bg-black text-white flex items-center justify-center mx-auto text-xl">
              ✓
            </div>
            <h4 className="text-xl font-medium text-black">Support Request Logged</h4>
            {ticketId && (
              <div className="inline-block px-3 py-1 rounded-full bg-black/5 text-xs font-mono-identia text-neutral-700">
                Reference: {ticketId}
              </div>
            )}
            <p className="text-sm text-neutral-600 max-w-xs mx-auto leading-relaxed">
              Thanks, {formData.name}. The 1CloudHub IT &amp; Knowledge Ops team for {formData.region} has received your request and will follow up shortly.
            </p>
            <button
              onClick={handleClose}
              className="mt-4 px-6 py-2.5 rounded-full bg-black text-white text-xs font-medium hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
