import { AuthForm } from "@/components/auth/auth-form";

export const dynamic = "force-dynamic";

export default function SignInPage() {
  return <AuthForm mode="signin" />;
}
