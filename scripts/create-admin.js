// Create (or report) an admin login. Attaches to tenant_default — the tenant that holds the
// demo-seeded data — so logging in shows populated dashboards.
// Usage: node scripts/create-admin.js [email] [password] [tenant_id]
import { createUser, getUserByEmail } from "../src/db.js";
import { hashPassword } from "../src/auth.js";

const email = (process.argv[2] || "admin@deliverybrain.local").trim().toLowerCase();
const password = process.argv[3] || "Delivery!2026";
const tenant_id = process.argv[4] || "tenant_default";

if (getUserByEmail(email)) {
  console.log(`already exists: ${email} (tenant ${tenant_id})`);
} else {
  createUser({ tenant_id, email, role: "admin", password_hash: hashPassword(password) });
  console.log(`created admin: ${email}`);
}
console.log(`\n  Login →  email: ${email}\n           password: ${password}\n`);
