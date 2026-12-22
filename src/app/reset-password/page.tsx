import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function ResetPasswordPage(): never {
  redirect("/signin");
}
