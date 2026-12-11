import type { Metadata } from "next";
import { AuthShell } from "../_components/auth-shell";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return (
    <AuthShell title="Welcome back" subtitle="Sign in to see your computers and everything your AI asked.">
      <LoginForm />
    </AuthShell>
  );
}
