import { randomBytes } from "node:crypto";
import { admin, clean, fail } from "@/lib/server/admin";

// The helper on a new computer calls this with a one-time invite code.
// It gets back its own sign-in, which can only see and answer requests sent to that computer.
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(400, "Send the invite code.");
  }

  const code = clean(body.code, 40).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 8) {
    return fail(400, "That code does not look right. It has 8 letters and numbers, like ABCD-EFGH.");
  }

  const db = admin();

  // Claim one use of the code in one database statement, so a used, full or expired code never works.
  const { data: ownerId } = await db.rpc("claim_invite", { p_code: code });

  if (!ownerId) {
    const { data: existing } = await db
      .from("invites")
      .select("uses, max_uses, expires_at")
      .eq("code", code)
      .maybeSingle();
    if (!existing) return fail(404, "No invite has that code. Check it and try again.");
    if (Date.parse(existing.expires_at) <= Date.now()) return fail(410, "That code expired. Ask for a new one.");
    if (existing.max_uses > 1) return fail(410, "That room code is full. Ask for a new one.");
    return fail(410, "That code was already used. Ask for a new one.");
  }

  const invite = { owner_id: ownerId as string };
  const unclaim = () => db.rpc("release_invite", { p_code: code });

  const { data: owner } = await db.from("owners").select("name").eq("id", invite.owner_id).single();

  const { data: computer, error: computerError } = await db
    .from("computers")
    .insert({
      owner_id: invite.owner_id,
      name: clean(body.name, 80) || "Computer",
      person: clean(body.person, 80) || null,
      platform: clean(body.platform, 40) || null,
      home_dir: clean(body.home_dir, 300) || null,
      version: clean(body.version, 20) || null,
    })
    .select("id")
    .single();
  if (computerError || !computer) {
    await unclaim();
    return fail(500, "Could not add this computer. Try again.");
  }

  const email = `computer-${computer.id}@bridge.invalid`;
  const password = randomBytes(32).toString("base64url");
  const { data: user, error: userError } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { computer_id: computer.id },
  });
  if (userError || !user.user) {
    await db.from("computers").delete().eq("id", computer.id);
    await unclaim();
    return fail(500, "Could not add this computer. Try again.");
  }

  await db.from("computers").update({ device_user: user.user.id }).eq("id", computer.id);
  await db.from("invites").update({ computer_id: computer.id }).eq("code", code).eq("max_uses", 1);

  return Response.json({
    computer_id: computer.id,
    email,
    password,
    owner_name: owner?.name ?? "Someone",
    supabase_url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    supabase_key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
}
