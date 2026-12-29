// `node scripts/live-check.ts <commit> <newest commit on main>`: checks the live site after a deployment, and exits 1 with what is wrong.
// It asks for the home page, its scripts and the recorder's settings. It runs no script of the page, so it makes no recording.
const SITE = "https://spritebooth.com";

/** What is wrong with the live site, one line for each. */
export async function problems(deployed: string, newest: string, site = SITE): Promise<string[]> {
  const found: string[] = [];
  if (deployed !== newest) found.push(`the deployment is of ${deployed.slice(0, 9)}, and the newest commit on main is ${newest.slice(0, 9)}`);

  const ask = (path: string) => fetch(new URL(path, site), { signal: AbortSignal.timeout(20_000) });
  const home = await ask("/");
  if (!home.ok) return [...found, `the home page answers ${home.status}`];
  const paths = new Set(Array.from((await home.text()).matchAll(/\/_next\/static\/[^"'\\\s]+?\.js/g), ([path]) => path));
  const scripts = await Promise.all([...paths].map(async (path) => (await ask(path)).text()));
  const key = scripts.join("\n").match(/\bphc_\w+/)?.[0];
  if (!key) return [...found, `none of the home page's ${scripts.length} scripts has an analytics key, so no visit is recorded`];

  const settings = await ask(`/relay/array/${key}/config`);
  if (settings.status !== 200) found.push(`the relay answers ${settings.status} when asked for the recorder's settings`);
  return found;
}

if (import.meta.main) {
  const [deployed, newest] = process.argv.slice(2);
  if (!deployed || !newest) throw new Error("which commits? node scripts/live-check.ts <deployed> <newest on main>");
  const found = await problems(deployed, newest);
  for (const line of found) console.error(`FAIL: ${line}`);
  if (found.length) process.exitCode = 1;
  else console.log("ok: the newest commit is live, with the recorder and its settings");
}
