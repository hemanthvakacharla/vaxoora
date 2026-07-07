// Phase M8 self-check: tenancy + auth (scrypt/sessions) + RBAC isolation.
// No API calls. Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
// AUTH_ENABLED=true so the enforcement paths (requireRole) are exercised.
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

process.env.AUTH_ENABLED = "true";
const tempDb = join(tmpdir(), `test-phase-m8-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");
const auth = await import("./src/auth.js");

try {
  // Password hashing round-trip.
  const h = auth.hashPassword("s3cret!");
  assert.ok(h.includes(":"), "hash stored as salt:hash");
  assert.equal(auth.verifyPassword("s3cret!", h), true, "correct password verifies");
  assert.equal(auth.verifyPassword("wrong", h), false, "wrong password rejected");

  // Bootstrap a tenant + admin. Never returns the password hash.
  const reg = auth.registerTenantAdmin({ tenant_name: "Acme", email: "a@acme.com", password: "pw12345" });
  assert.ok(reg.user.role === "admin" && reg.tenant.id, "admin created under a tenant");
  assert.ok(!("password_hash" in reg.user), "hash never returned");

  // Duplicate email rejected.
  assert.throws(() => auth.registerTenantAdmin({ tenant_name: "Acme2", email: "a@acme.com", password: "x" }), "duplicate email rejected");

  // Login issues a token scoped to the tenant.
  const lg = auth.login({ email: "a@acme.com", password: "pw12345" });
  assert.ok(typeof lg.token === "string" && lg.user.tenant_id === reg.tenant.id, "login returns token + tenant");
  assert.throws(() => auth.login({ email: "a@acme.com", password: "nope" }), "bad password rejected");

  // Token -> user resolution.
  const me = auth.userFromToken(lg.token);
  assert.ok(me && me.email === "a@acme.com", "token resolves to user");
  assert.equal(auth.userFromToken("garbage"), null, "bogus token resolves to null");

  // Second tenant, for isolation.
  const regB = auth.registerTenantAdmin({ tenant_name: "Beta", email: "b@beta.com", password: "pw67890" });
  auth.login({ email: "b@beta.com", password: "pw67890" });

  // TENANT ISOLATION: each tenant only sees its own projects.
  const acmeList = db.tenantContext.run({ tenant_id: reg.tenant.id, user: {} }, () => {
    db.createProject({ name: "Acme P" });
    return db.listProjects();
  });
  const betaList = db.tenantContext.run({ tenant_id: regB.tenant.id, user: {} }, () => {
    db.createProject({ name: "Beta P" });
    return db.listProjects();
  });
  const acmeNames = acmeList.map(p => p.name);
  const betaNames = betaList.map(p => p.name);
  assert.ok(acmeNames.includes("Acme P") && !acmeNames.includes("Beta P"), "Acme sees only Acme's project");
  assert.ok(betaNames.includes("Beta P") && !betaNames.includes("Acme P"), "Beta sees only Beta's project");

  // RBAC: a viewer hitting a manager-guarded route gets 403.
  const mw = auth.requireRole("manager");
  const req = { user: { role: "viewer" } };
  const res = { status(c) { this._c = c; return this; }, json() { return this; } };
  let nexted = false;
  mw(req, res, () => { nexted = true; });
  assert.equal(res._c, 403, "viewer blocked from manager route");
  assert.equal(nexted, false, "next not called on 403");

  console.log("ok — E11a: tenancy + auth (scrypt/sessions) + RBAC isolation");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
