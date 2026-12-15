// Edge Function: admin-users
// Permite a un administrador crear / editar / eliminar usuarios y restablecer claves.
// Usa la service_role key que Supabase inyecta automáticamente en el entorno de la
// función (SUPABASE_SERVICE_ROLE_KEY); nunca llega al navegador.
//
// Despliegue: Supabase Dashboard -> Edge Functions -> Deploy a new function -> nombre
// "admin-users" -> pegar este archivo. (Dejar activado "Verify JWT".)
import { createClient } from "npm:@supabase/supabase-js@2";

const PAGES = ["dashboard", "search", "reincidences", "blocks", "update"];
const ROLES = ["admin", "user", "connector"];

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function tempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("") + "!7";
}

function cleanPerms(p: unknown): string[] {
  if (!Array.isArray(p)) return [];
  return [...new Set(p.filter((x) => typeof x === "string" && PAGES.includes(x)))] as string[];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "No autenticado" }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 1) Quién llama, y ¿es administrador activo?
  const { data: u, error: uErr } = await admin.auth.getUser(jwt);
  if (uErr || !u?.user) return json({ error: "Sesión inválida" }, 401);
  const callerId = u.user.id;
  const { data: caller } = await admin
    .from("profiles")
    .select("role,is_active")
    .eq("id", callerId)
    .maybeSingle();
  if (!caller || caller.role !== "admin" || !caller.is_active) {
    return json({ error: "Solo un administrador puede gestionar usuarios" }, 403);
  }

  let body: Record<string, any>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  try {
    switch (body.action) {
      case "create": {
        const email = String(body.email ?? "").trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Correo inválido" }, 400);
        const role = ROLES.includes(body.role) ? body.role : "user";
        const password = body.password ? String(body.password) : tempPassword();
        if (password.length < 8) return json({ error: "La clave debe tener al menos 8 caracteres" }, 400);

        const { data, error } = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { full_name: String(body.full_name ?? "").trim() },
        });
        if (error || !data.user) return json({ error: error?.message ?? "No se pudo crear" }, 400);

        // El trigger ya creó el perfil; se completa rol y permisos.
        const { error: pErr } = await admin
          .from("profiles")
          .update({
            full_name: String(body.full_name ?? "").trim(),
            role,
            permissions: cleanPerms(body.permissions),
            // El conector no entra por la web: no necesita cambiar clave.
            must_change_password: role !== "connector",
          })
          .eq("id", data.user.id);
        if (pErr) return json({ error: pErr.message }, 400);
        return json({ ok: true, id: data.user.id, email, temp_password: password });
      }

      case "reset_password": {
        const id = String(body.id ?? "");
        const password = body.password ? String(body.password) : tempPassword();
        if (password.length < 8) return json({ error: "La clave debe tener al menos 8 caracteres" }, 400);
        const { error } = await admin.auth.admin.updateUserById(id, { password });
        if (error) return json({ error: error.message }, 400);
        await admin.from("profiles").update({ must_change_password: true }).eq("id", id);
        return json({ ok: true, temp_password: password });
      }

      case "delete": {
        const id = String(body.id ?? "");
        if (id === callerId) return json({ error: "No puedes eliminar tu propio usuario" }, 400);
        const { error } = await admin.auth.admin.deleteUser(id);
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }

      default:
        return json({ error: "Acción desconocida" }, 400);
    }
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
