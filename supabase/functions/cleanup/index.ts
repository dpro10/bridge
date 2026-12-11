// Deletes files people sent through Bridge once they are 24 hours old, and marks
// those requests so the website can say the file is gone.
// Safe to call at any time: it only ever removes files older than 24 hours.
import { createClient } from "jsr:@supabase/supabase-js@2";

function serviceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  return keys.default ?? Object.values(keys)[0];
}

Deno.serve(async () => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), {
    auth: { persistSession: false },
  });

  let removed = 0;
  for (let round = 0; round < 20; round++) {
    const { data, error } = await db.rpc("old_transfers", { max_rows: 500 });
    if (error) return Response.json({ error: error.message, removed }, { status: 500 });

    const names = ((data ?? []) as { name: string }[]).map((row) => row.name);
    if (names.length === 0) break;

    const { error: removeError } = await db.storage.from("transfers").remove(names);
    if (removeError) return Response.json({ error: removeError.message, removed }, { status: 500 });
    removed += names.length;

    const requestIds = [...new Set(names.map((name) => name.split("/")[0]))];
    await db.rpc("mark_files_deleted", { ids: requestIds });

    if (names.length < 500) break;
  }

  return Response.json({ removed });
});
