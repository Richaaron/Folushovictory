import { assertConfig } from "../src/config.js";
import { updateUser, getUserByUsername, createUser } from "../src/repos/users.js";
import { hashPassword } from "../src/security.js";
import { Roles } from "../src/constants.js";

async function resetAdmin() {
  assertConfig();

  const username = process.env.ADMIN_USERNAME || process.argv[2];
  const password = process.env.ADMIN_PASSWORD || process.argv[3];

  if (!username || !password) {
    console.error(
      "Usage: ADMIN_USERNAME=<username> ADMIN_PASSWORD=<password> node scripts/resetAdmin.js\n" +
        "   or: node scripts/resetAdmin.js <username> <password>"
    );
    process.exit(1);
  }

  const passwordHash = await hashPassword(password);

  const existing = await getUserByUsername(username);
  if (existing) {
    await updateUser(username, { passwordHash, portal: "ADMIN", role: Roles.ADMIN });
    console.log(`✅ Admin password reset for ${username}`);
  } else {
    await createUser({
      username,
      portal: "ADMIN",
      role: Roles.ADMIN,
      displayName: "School Admin",
      passwordHash
    }, { docId: username });
    console.log(`✅ Admin user created: ${username}`);
  }
  process.exit(0);
}

resetAdmin();
