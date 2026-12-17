import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AuthLayout } from '../components/layout/AuthLayout';
import { safeNext } from '../components/layout/ProtectedRoute';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { TextField } from '../components/ui/TextField';
import { useAuth } from '../context/AuthContext';
import { errorMessage, fieldErrors } from '../lib/api';

type Field = 'name' | 'email' | 'password';

function validate(v: Record<Field, string>, confirm: string): Partial<Record<Field | 'confirm', string>> {
  const e: Partial<Record<Field | 'confirm', string>> = {};
  if (v.name.trim().length < 2) e.name = 'Enter your full name';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) e.email = 'Enter a valid email';
  if (v.password.length < 8 || !/[A-Za-z]/.test(v.password) || !/\d/.test(v.password)) e.password = 'At least 8 characters with a letter and a number';
  if (confirm !== v.password) e.confirm = 'Passwords do not match';
  return e;
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [values, setValues] = useState<Record<Field, string>>({ name: '', email: '', password: '' });
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field | 'confirm', string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: Field) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const local = validate(values, confirm);
    setErrors(local);
    setFormError(null);
    if (Object.keys(local).length > 0) return;
    setBusy(true);
    try {
      await register({ name: values.name.trim(), email: values.email.trim(), password: values.password });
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
    <AuthLayout title="Create your account" subtitle="Just your name, work email and a password.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {formError && <Alert tone="error">{formError}</Alert>}
        <TextField label="Full name" autoComplete="name" value={values.name} onChange={set('name')} error={errors.name} autoFocus />
        <TextField label="Work email" type="email" autoComplete="email" value={values.email} onChange={set('email')} error={errors.email} />
        <TextField label="Password" type="password" autoComplete="new-password" value={values.password} onChange={set('password')} error={errors.password} hint="8+ characters, with a letter and a number" />
        <TextField label="Confirm password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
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
