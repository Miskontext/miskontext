// Prints a password hash for the owner account. Type the password here, on
// your own machine; it is never shown or saved. Then store the printed hash:
//   netlify env:set OWNER_PASSWORD_HASH <hash>
// and put the same line in .env for local runs.
import { randomBytes, scrypt } from "node:crypto";
import { createInterface } from "node:readline";

function ask(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.startsWith(question)) process.stdout.write(question);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

const first = await ask("New owner password (10+ characters): ");
if (first.length < 10) {
  console.error("Too short. Use at least 10 characters.");
  process.exit(1);
}
const second = await ask("Type it again: ");
if (first !== second) {
  console.error("The two passwords don't match.");
  process.exit(1);
}
const salt = randomBytes(16);
scrypt(first, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
  if (err) throw err;
  const hash = ["scrypt", 16384, 8, 1, salt.toString("base64"), key.toString("base64")].join(":");
  console.log("\nYour password hash (safe to store, it can't be turned back into the password):\n");
  console.log(hash);
  console.log("\nSave it on Netlify (single quotes matter):");
  console.log(`  netlify env:set OWNER_PASSWORD_HASH '${hash}'`);
  console.log("and add this line to .env for local runs:");
  console.log(`  OWNER_PASSWORD_HASH='${hash}'`);
});
