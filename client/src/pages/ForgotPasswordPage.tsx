import { Link } from 'react-router';
import { AuthLayout } from '../components/layout/AuthLayout';

/** No email/SMS service: an admin sends the player a one-time reset link. */
export function ForgotPasswordPage() {
  return (
    <AuthLayout title="Forgot your password?" subtitle="No problem – an admin can send you a reset link.">
      <ol className="list-decimal space-y-2 pl-5 text-sm text-gray-700">
        <li>Ask a TT Arena admin to reset your password.</li>
        <li>They will send you a link (for example on WhatsApp).</li>
        <li>Open the link and choose a new password. It works once, for 30 minutes.</li>
      </ol>
      <p className="mt-6 text-center text-sm text-gray-600">
        Remembered it?{' '}
        <Link to="/login" className="font-semibold text-brand-800 hover:underline">
          Log in
        </Link>
      </p>
    </AuthLayout>
  );
}
