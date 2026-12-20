import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AuthLayout } from '../components/layout/AuthLayout';
import { safeNext } from '../components/layout/ProtectedRoute';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { TextField } from '../components/ui/TextField';
import { useAuth } from '../context/AuthContext';
import { errorMessage, fieldErrors } from '../lib/api';

type Field = 'name' | 'email' | 'phone' | 'password';

function validate(v: Record<Field, string>): Partial<Record<Field, string>> {
  const e: Partial<Record<Field, string>> = {};
  if (v.name.trim().length < 2) e.name = 'Enter your full name';
  const email = v.email.trim();
  const phoneDigits = v.phone.replace(/\D/g, '');
  if (!email && !phoneDigits) e.phone = 'Enter a phone number or an email';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = 'Enter a valid email';
  if (phoneDigits && (phoneDigits.length < 10 || phoneDigits.length > 15)) e.phone = 'Enter a valid phone number';
  if (v.password.length < 8 || !/[A-Za-z]/.test(v.password) || !/\d/.test(v.password)) e.password = 'At least 8 characters with a letter and a number';
  return e;
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [values, setValues] = useState<Record<Field, string>>({ name: '', email: '', phone: '', password: '' });
  const [showPw, setShowPw] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: Field) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const local = validate(values);
    setErrors(local);
    setFormError(null);
    if (Object.keys(local).length > 0) return;
    setBusy(true);
    try {
      await register({ name: values.name.trim(), email: values.email.trim() || undefined, phone: values.phone.trim() || undefined, password: values.password });
      navigate(next, { replace: true });
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      setFormError(Object.keys(fields).length ? null : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Create your account" subtitle="Takes 20 seconds.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {formError && <Alert tone="error">{formError}</Alert>}
        <TextField label="Full name" autoComplete="name" value={values.name} onChange={set('name')} error={errors.name} autoFocus />
        <TextField label="Phone number" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={values.phone} onChange={set('phone')} error={errors.phone} />
        <TextField label="Email" type="email" autoComplete="email" value={values.email} onChange={set('email')} error={errors.email} hint="Fill in at least one, phone or email. You can log in with either." />
        <TextField label="Password" type={showPw ? 'text' : 'password'} autoComplete="new-password" value={values.password} onChange={set('password')} error={errors.password} hint="8+ characters, with a letter and a number" />
        <label className="flex items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} className="size-4" />
          Show password
        </label>
        <Button type="submit" block size="lg" loading={busy}>
          Create account
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-gray-600">
        Already registered?{' '}
        <Link to={`/login?next=${encodeURIComponent(next)}`} className="font-semibold text-brand-800 hover:underline">
          Log in
        </Link>
      </p>
    </AuthLayout>
  );
}
