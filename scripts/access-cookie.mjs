// `npm run access-cookie`: prints the cookie that opens the home page of this worktree's dev server, as name=value.
// There is one only while `npm run dev` runs with an access code and a key it made up itself, so it opens nothing else.
import { existsSync, readFileSync } from "node:fs";

if (existsSync(".dev-cookie")) process.stdout.write(readFileSync(".dev-cookie", "utf8"));
else {
  console.error("No cookie to print: npm run dev isn't running here, or it has a real access code or key. Then enter the code on the page.");
  process.exitCode = 1;
}
