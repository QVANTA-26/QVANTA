import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import AuthForm, { type AuthFormValues } from '@/components/auth/AuthForm';
import { useAuthStore } from '@/store/auth';
import { getSafeAuthRedirect } from '@/lib/auth-navigation';

const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const signUp = useAuthStore((state) => state.signUp);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const redirectPath = getSafeAuthRedirect(searchParams.get('next'));

  const handleSubmit = async (values: AuthFormValues) => {
    if (!values.termsAccepted) {
      setError('Please accept the Terms of Service and Privacy Policy before creating your account.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await signUp(values.email, values.password);
      navigate(redirectPath, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthForm
      mode="register"
      title="Create your account"
      subtitle="Start your quantum learning journey with QVANTA. Your account and progress are stored only in this browser, so nothing leaves your device."
      submitLabel="Create account"
      onSubmit={handleSubmit}
      loading={loading}
      error={error}
    />
  );
};

export default RegisterPage;
