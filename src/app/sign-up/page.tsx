import { AuthForm } from "@/components/auth/auth-form";

export const dynamic = "force-dynamic";

export default function SignUpPage() {
  return <AuthForm mode="signup" />;
}
