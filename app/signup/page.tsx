import type { Metadata } from "next";
import { AuthShell } from "../_components/auth-shell";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = {
  title: "Sign up",
};

export default function SignupPage() {
  return (
    <AuthShell title="Make your account" subtitle="Then add a computer and connect your AI. It takes two pasted lines.">
      <SignupForm />
    </AuthShell>
  );
}
