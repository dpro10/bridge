import { admin, clean, fail } from "@/lib/server/admin";

// Creates a website account (an "owner") without a confirmation email, then the browser signs in.
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(400, "Send your name, email and password.");
  }

  const name = clean(body.name, 60);
  const email = clean(body.email, 200).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";

  if (!name) return fail(400, "Add your name. It is shown on the popups your AI sends.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith(".invalid")) {
    return fail(400, "That email does not look right.");
  }
  if (password.length < 8) return fail(400, "Use a password with at least 8 characters.");

  const db = admin();
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name },
  });
  if (error || !data.user) {
    if (error && (error.code === "email_exists" || /already/i.test(error.message))) {
      return fail(409, "That email already has an account. Sign in instead.");
    }
    return fail(500, "Could not create the account. Try again.");
  }

  const { error: ownerError } = await db.from("owners").insert({ id: data.user.id, name });
  if (ownerError) {
    await db.auth.admin.deleteUser(data.user.id);
    return fail(500, "Could not create the account. Try again.");
  }
  return Response.json({ ok: true });
}
