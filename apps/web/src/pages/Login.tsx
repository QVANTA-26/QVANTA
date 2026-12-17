import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import AuthForm from '@/components/auth/AuthForm';
import { useAuthStore } from '@/store/auth';
import { LocalAuthError } from '@/lib/local-auth';
import { getSafeAuthRedirect } from '@/lib/auth-navigation';

const DEMO_EMAIL = 'dev@qvanta.ai';
const DEMO_PASSWORD = 'dev-password';

const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const signIn = useAuthStore((state) => state.signIn);
  const signUp = useAuthStore((state) => state.signUp);
  const [loading, setLoading] = React.useState(false);
  const redirectPath = getSafeAuthRedirect(searchParams.get('next'));
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (values: { email: string; password: string }) => {
    setLoading(true);
    setError(null);

    try {
      await signIn(values.email, values.password);
      navigate(redirectPath, { replace: true });
    } catch (err) {
      // The documented demo credentials create their local account on first
      // use, so a fresh browser can try the app without a sign-up detour.
      const isDemo = values.email.trim().toLowerCase() === DEMO_EMAIL && values.password === DEMO_PASSWORD;
      if (isDemo && err instanceof LocalAuthError && err.code === 'INVALID_CREDENTIALS') {
        try {
          await signUp(values.email, values.password);
          navigate(redirectPath, { replace: true });
          return;
        } catch (signUpErr) {
          setError(signUpErr instanceof Error ? signUpErr.message : 'Could not create the demo account.');
          return;
        }
      }

      setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthForm
      mode="login"
      title="Welcome back"
      subtitle="Sign in to continue building quantum circuits, running simulations, and learning with your AI tutor. Your account and progress stay on this device."
      submitLabel="Sign in"
      onSubmit={handleSubmit}
      loading={loading}
      error={error}
    />
  );
};

export default LoginPage;
