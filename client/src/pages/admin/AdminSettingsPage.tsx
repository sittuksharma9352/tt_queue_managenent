import { useEffect, useState, type FormEvent } from 'react';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Select } from '../../components/ui/Select';
import { PageLoader } from '../../components/ui/Spinner';
import { TextField } from '../../components/ui/TextField';
import { Toggle } from '../../components/ui/Toggle';
import { useToast } from '../../context/ToastContext';
import { api, errorCode, errorMessage, fieldErrors } from '../../lib/api';
import type { AdminQrInfo, AdminSettings, QrMode } from '../../types/api';

interface Form {
  allowSingles: boolean;
  allowManualAssignment: boolean;
  streakLimitOn: boolean;
  winnerStreakLimit: string;
  autoRequeueLosers: boolean;
  autoStartMatches: boolean;
  requeueRetiredChampions: boolean;
  checkInTimeoutSeconds: string;
  requireResultConfirmation: boolean;
  qrMode: QrMode;
  qrRotationSeconds: string;
  dailyResetTime: string;
  timezone: string;
  allowedEmailDomains: string;
}

const toForm = (s: AdminSettings): Form => ({
  allowSingles: s.allowSingles,
  allowManualAssignment: s.allowManualAssignment,
  streakLimitOn: s.winnerStreakLimit !== null,
  winnerStreakLimit: String(s.winnerStreakLimit ?? 3),
  autoRequeueLosers: s.queueConfiguration.autoRequeueLosers,
  autoStartMatches: s.queueConfiguration.autoStartMatches ?? true,
  requeueRetiredChampions: s.queueConfiguration.requeueRetiredChampions,
  checkInTimeoutSeconds: String(s.queueConfiguration.checkInTimeoutSeconds),
  requireResultConfirmation: s.queueConfiguration.requireResultConfirmation,
  qrMode: s.queueConfiguration.qrMode,
  qrRotationSeconds: String(s.queueConfiguration.qrRotationSeconds),
  dailyResetTime: s.queueConfiguration.dailyResetTime,
  timezone: s.queueConfiguration.timezone,
  allowedEmailDomains: s.queueConfiguration.allowedEmailDomains.join(', '),
});

function QrCard({ mode }: { mode: QrMode }) {
  const toast = useToast();
  const [qr, setQr] = useState<AdminQrInfo | null>(null);
  const [confirm, setConfirm] = useState<null | 'static' | 'key'>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.get<AdminQrInfo>('/admin/qr').then((r) => setQr(r.data)).catch((e) => toast.show(errorMessage(e), 'error'));
  useEffect(() => {
    void load();
  }, [mode]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show('Link copied', 'success');
    } catch {
      toast.show('Could not copy – select the link and copy it manually.', 'warning');
    }
  };
  const rotate = async () => {
    setBusy(true);
    try {
      await api.post(confirm === 'static' ? '/admin/qr/rotate-static' : '/admin/display-key/rotate');
      toast.show(confirm === 'static' ? 'New printed QR code generated. Print and replace the old one.' : 'New display link generated. Open it on the TV.', 'success');
      setConfirm(null);
      await load();
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="QR code & table display">
      {!qr ? (
        <PageLoader label="Loading…" />
      ) : (
        <div className="space-y-5">
          <div>
            <p className="text-sm font-semibold text-gray-900">TV display link</p>
            <p className="mb-2 text-xs text-gray-500">Open this on the screen next to the table. It shows the live queue and the rotating join QR code. Keep it private – anyone with it can show the QR code.</p>
            <div className="flex gap-2">
              <input readOnly value={qr.displayUrl} onFocus={(e) => e.currentTarget.select()} className="h-10 min-w-0 flex-1 rounded-lg border border-gray-300 bg-gray-50 px-3 font-mono text-xs" aria-label="Display link" />
              <Button size="sm" variant="secondary" onClick={() => void copy(qr.displayUrl)}>
                Copy
              </Button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <a href={qr.displayUrl} target="_blank" rel="noreferrer" className="text-sm font-semibold text-brand-800 hover:underline">
                Open display ↗
              </a>
              <button type="button" onClick={() => setConfirm('key')} className="text-sm font-semibold text-red-700 hover:underline">
                Generate a new link
              </button>
            </div>
          </div>

          {qr.static ? (
            <div className="border-t border-gray-100 pt-4">
              <p className="text-sm font-semibold text-gray-900">Printed QR code (version {qr.static.version})</p>
              <p className="mb-2 text-xs text-gray-500">Print this and stick it at the table. It never expires – replace it if a photo of it gets shared.</p>
              <div className="flex flex-wrap items-end gap-4">
                <img src={qr.static.dataUrl} alt="Printed join QR code" className="size-44 rounded-xl ring-1 ring-gray-200" />
                <div className="flex flex-col gap-2">
                  <a href={qr.static.dataUrl} download={`tt-arena-qr-v${qr.static.version}.png`} className="text-sm font-semibold text-brand-800 hover:underline">
                    Download PNG
                  </a>
                  <button type="button" onClick={() => setConfirm('static')} className="text-left text-sm font-semibold text-red-700 hover:underline">
                    Replace with a new code
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className="border-t border-gray-100 pt-4 text-xs text-gray-500">QR mode is “rotating only”: players must scan the live code on the TV display. Switch QR mode to “Static” or “Both” to get a printable code.</p>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'static' ? 'Replace the printed QR code?' : 'Generate a new display link?'}
        tone="danger"
        confirmLabel="Replace"
        loading={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void rotate()}
      >
        {confirm === 'static' ? 'The current printed code stops working immediately.' : 'The TV using the current link stops updating until you open the new link on it.'}
      </ConfirmDialog>
    </Card>
  );
}

export function AdminSettingsPage() {
  const toast = useToast();
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const { data } = await api.get<{ settings: AdminSettings }>('/admin/settings');
      setSettings(data.settings);
      setForm(toForm(data.settings));
      setLoadError(null);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  };
  useEffect(() => {
    void load();
  }, []);

  if (loadError) return <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={() => void load()}>Retry</Button>}>{loadError}</Alert>;
  if (!settings || !form) return <PageLoader label="Loading settings…" />;

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(settings));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const { data } = await api.patch<{ settings: AdminSettings }>('/admin/settings', {
        version: settings.version,
        allowSingles: form.allowSingles,
        allowManualAssignment: form.allowManualAssignment,
        winnerStreakLimit: form.streakLimitOn ? Number(form.winnerStreakLimit) : null,
        queueConfiguration: {
          autoRequeueLosers: form.autoRequeueLosers,
          autoStartMatches: form.autoStartMatches,
          requeueRetiredChampions: form.requeueRetiredChampions,
          checkInTimeoutSeconds: Number(form.checkInTimeoutSeconds),
          requireResultConfirmation: form.requireResultConfirmation,
          qrMode: form.qrMode,
          qrRotationSeconds: Number(form.qrRotationSeconds),
          dailyResetTime: form.dailyResetTime,
          timezone: form.timezone.trim(),
          allowedEmailDomains: form.allowedEmailDomains.split(/[\s,]+/).map((d) => d.trim()).filter(Boolean),
        },
      });
      setSettings(data.settings);
      setForm(toForm(data.settings));
      toast.show('Settings saved', 'success');
    } catch (err) {
      if (errorCode(err) === 'STALE_UPDATE') {
        toast.show('Another admin changed the settings. The latest values were loaded – review and save again.', 'error', 8000);
        await load();
      } else {
        const f = fieldErrors(err);
        setErrors(Object.fromEntries(Object.entries(f).map(([k, v]) => [k.replace(/^queueConfiguration\./, ''), v])));
        toast.show(errorMessage(err), 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
      <form onSubmit={save} className="space-y-5" noValidate>
        <Card title="Match rules">
          <div className="divide-y divide-gray-100">
            <Toggle label="Allow singles" description="Play 1v1 when only 2–3 players are waiting. Doubles is always preferred." checked={form.allowSingles} onChange={(v) => set('allowSingles', v)} />
            <Toggle label="Limit winning streak" description="Champions leave the table after this many wins in a row." checked={form.streakLimitOn} onChange={(v) => set('streakLimitOn', v)} />
            {form.streakLimitOn && (
              <div className="py-3">
                <TextField label="Maximum wins in a row" type="number" min={1} max={50} value={form.winnerStreakLimit} onChange={(e) => set('winnerStreakLimit', e.target.value)} error={errors.winnerStreakLimit} />
              </div>
            )}
            <Toggle label="Re-queue retired champions" description="Champions who hit the streak limit go back to the end of the queue." checked={form.requeueRetiredChampions} onChange={(v) => set('requeueRetiredChampions', v)} />
            <Toggle label="Start matches automatically" description="The match starts as soon as 4 players are set – no check-in." checked={form.autoStartMatches} onChange={(v) => set('autoStartMatches', v)} />
            <Toggle label="Re-queue losers automatically" description="Losing players rejoin the end of the queue without scanning again." checked={form.autoRequeueLosers} onChange={(v) => set('autoRequeueLosers', v)} />
            <Toggle label="Admin must confirm results" description="A reported result waits for an admin to confirm it. Off: it counts immediately." checked={form.requireResultConfirmation} onChange={(v) => set('requireResultConfirmation', v)} />
            <Toggle label="Allow admins to re-pair players" checked={form.allowManualAssignment} onChange={(v) => set('allowManualAssignment', v)} />
          </div>
        </Card>

        <Card title="Queue & timing">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Check-in time (seconds)" type="number" min={30} max={900} value={form.checkInTimeoutSeconds} onChange={(e) => set('checkInTimeoutSeconds', e.target.value)} error={errors.checkInTimeoutSeconds} hint="30–900. Players who don't check in lose their spot." />
            <TextField label="Daily reset time" type="time" value={form.dailyResetTime} onChange={(e) => set('dailyResetTime', e.target.value)} error={errors.dailyResetTime} hint="The queue is cleared every day at this time." />
            <TextField label="Time zone" value={form.timezone} onChange={(e) => set('timezone', e.target.value)} error={errors.timezone} hint="e.g. Asia/Kolkata" />
            <Select label="QR mode" value={form.qrMode} onChange={(e) => set('qrMode', e.target.value as QrMode)}>
              <option value="ROTATING">Rotating (TV display only)</option>
              <option value="STATIC">Static (printed code only)</option>
              <option value="BOTH">Both</option>
            </Select>
            {form.qrMode !== 'STATIC' && (
              <TextField label="QR rotation (seconds)" type="number" min={15} max={600} value={form.qrRotationSeconds} onChange={(e) => set('qrRotationSeconds', e.target.value)} error={errors.qrRotationSeconds} />
            )}
            <TextField
              className="sm:col-span-2"
              label="Allowed email domains"
              value={form.allowedEmailDomains}
              onChange={(e) => set('allowedEmailDomains', e.target.value)}
              error={errors.allowedEmailDomains}
              hint="Comma-separated, e.g. company.com. Leave empty to allow any email to register."
            />
          </div>
        </Card>

        <div className={`flex items-center justify-end gap-3 rounded-2xl p-3 ${dirty ? 'sticky bottom-20 z-10 bg-white/90 shadow-lg ring-1 ring-gray-200 backdrop-blur lg:bottom-4' : ''}`}>
          {dirty && <span className="text-sm text-amber-800">Unsaved changes</span>}
          <Button variant="secondary" disabled={!dirty || saving} onClick={() => setForm(toForm(settings))}>
            Discard
          </Button>
          <Button type="submit" loading={saving} disabled={!dirty}>
            Save settings
          </Button>
        </div>
      </form>
      <div>
        <QrCard mode={settings.queueConfiguration.qrMode} />
      </div>
    </div>
  );
}
