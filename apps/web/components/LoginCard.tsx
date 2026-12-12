import { LoginForm } from './LoginForm';

export function LoginCard({ next }: { next: string }) {
  return (
    <div className="login-card">
      <div className="brand-mark brand-mark-lg" aria-hidden="true">
        FA
      </div>
      <h1>Sign in</h1>
      <p className="sub">Finance AI Studio · proof of concept</p>
      <LoginForm next={next} />
      <p className="provenance">
        Proof of concept on synthetic data. Not connected to any financial system. Ask an
        administrator for an account.
      </p>
    </div>
  );
}
