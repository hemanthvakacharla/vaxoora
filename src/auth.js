// E11a auth: scrypt hashing, sessions, register/login/logout, RBAC middleware.
// Tenancy runs through db.js's tenantContext (AsyncLocalStorage). Never log/return password_hash.
import crypto from "node:crypto";
import {
  createTenant,
  createUser,
  getUserByEmail,
  getUserById,
  createSession,
  getSession,
  deleteSession,
  tenantContext,
} from "./db.js";

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64);
  return salt.toString("hex") + ":" + hash.toString("hex");
}

export function verifyPassword(pw, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [s, h] = stored.split(":");
  const salt = Buffer.from(s, "hex");
  const expected = Buffer.from(h, "hex");
  const actual = crypto.scryptSync(String(pw), salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export const AUTH_ENABLED = () => String(process.env.AUTH_ENABLED || "").toLowerCase() === "true";

const ROLES = ["viewer", "manager", "admin"];
const rank = (r) => ROLES.indexOf(r);

export function registerTenantAdmin({ tenant_name, email, password }) {
  if (!email || !password || !tenant_name) throw new Error("tenant_name, email, password required");
  if (getUserByEmail(String(email).trim().toLowerCase())) throw new Error("email already registered");
  const t = createTenant({ name: String(tenant_name).trim() });
  const u = createUser({
    tenant_id: t.id,
    email: String(email).trim().toLowerCase(),
    role: "admin",
    password_hash: hashPassword(password),
  });
  return { tenant: { id: t.id, name: t.name }, user: { id: u.id, email: u.email, role: u.role } };
}

export function login({ email, password }) {
  const u = getUserByEmail(String(email || "").trim().toLowerCase());
  if (!u || !verifyPassword(password, u.password_hash)) throw new Error("invalid credentials");
  const token = crypto.randomBytes(32).toString("hex");
  const expires_at = new Date(Date.now() + 7 * 86400000).toISOString();
  createSession({ user_id: u.id, tenant_id: u.tenant_id, token, expires_at });
  return { token, user: { id: u.id, email: u.email, role: u.role, tenant_id: u.tenant_id } };
}

export function logout(token) {
  return deleteSession(token);
}

export function userFromToken(token) {
  if (!token) return null;
  const s = getSession(token);
  if (!s) return null;
  if (new Date(s.expires_at) < new Date()) {
    deleteSession(token);
    return null;
  }
  const u = getUserById(s.user_id);
  return u ? { id: u.id, email: u.email, role: u.role, tenant_id: u.tenant_id } : null;
}

// Express middleware: attach user + run the rest of the request inside the tenant context.
export function attachUser(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "") || null;
  const user = userFromToken(token);
  req.user = user;
  if (!AUTH_ENABLED()) {
    // default: DEFAULT_TENANT admin (current behavior)
    return tenantContext.run({ tenant_id: "tenant_default", user: { role: "admin" } }, () => next());
  }
  if (!user) return next(); // unauthenticated; requireAuth will 401 on protected routes
  return tenantContext.run({ tenant_id: user.tenant_id, user }, () => next());
}

export function requireAuth(req, res, next) {
  if (!AUTH_ENABLED()) return next();
  if (!req.user) return res.status(401).json({ error: "authentication required" });
  next();
}

export function requireRole(min) {
  return (req, res, next) => {
    if (!AUTH_ENABLED()) return next();
    if (!req.user) return res.status(401).json({ error: "authentication required" });
    if (rank(req.user.role) < rank(min)) return res.status(403).json({ error: `requires ${min} role` });
    next();
  };
}
