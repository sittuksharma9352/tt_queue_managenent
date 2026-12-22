import { useState } from 'react';
import { Button } from '../ui/Button';

/** Shows a fresh password reset link so the admin can send it to the player (WhatsApp / copy). */
export function ResetLinkDialog({ link, onClose }: { link: { url: string; expiresAt: string; name: string } | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  if (!link) return null;
  const time = new Date(link.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const message = `Hi ${link.name.split(' ')[0]}, open this link to set a new TT Arena password (works once, until ${time}): ${link.url}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Password reset link">
      <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-xl">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Reset link for {link.name}</h2>
          <p className="text-sm text-gray-600">Send it only to {link.name.split(' ')[0]}. It works once and expires at {time}.</p>
        </div>
        <input readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} aria-label="Reset link" className="h-10 w-full rounded-lg border border-gray-300 bg-gray-50 px-3 font-mono text-xs" />
        <div className="grid grid-cols-2 gap-2">
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" className="rounded-xl bg-green-600 px-3 py-2.5 text-center text-sm font-semibold text-white hover:bg-green-700">
            Send on WhatsApp
          </a>
          <Button variant="secondary" onClick={() => void copy()}>
            {copied ? '✓ Copied' : 'Copy link'}
          </Button>
        </div>
        <Button variant="ghost" className="w-full" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}
