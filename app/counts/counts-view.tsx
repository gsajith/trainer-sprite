import { Lineup } from "@/app/lineup/lineup";
import look from "@/app/lineup/lineup.module.css";
import type { Attempt, Count, Stage } from "@/lib/attempts";
import styles from "./counts.module.css";

type Part = [name: string, counts: (count: Count) => boolean];

/** The stages in their order, each with the parts it is made of. */
const ROWS: { stage: Stage; name: string; parts: Part[] }[] = [
  {
    stage: "start",
    name: "Out of coins",
    parts: [
      ["Make key", ({ detail }) => detail === "make key"],
      ["Coin slot", ({ detail }) => detail === "coin slot"],
      ["Again after a checkout", ({ detail }) => detail === "again"],
      ["Coins page", ({ detail }) => detail === "coins page"],
      ["Account's button", ({ detail }) => detail === "account"], // which the coins page replaced
      ["With a photo", ({ photo }) => photo === true],
      ["Without a photo", ({ photo }) => photo === false],
    ],
  },
  {
    stage: "pack",
    name: "Pressed a pack",
    parts: [
      ["10 coins", ({ pack }) => pack === 10],
      ["30 coins", ({ pack }) => pack === 30],
      ["100 coins", ({ pack }) => pack === 100],
      ["As a guest", ({ guest }) => guest === true],
      ["As a member", ({ guest }) => guest === false],
    ],
  },
  { stage: "checkout", name: "Checkout", parts: [["Opened", ({ detail }) => detail === "opened"], ["Didn't open", ({ detail }) => detail === "failed"]] },
  { stage: "back", name: "Left Stripe's page", parts: [["Paid", ({ detail }) => detail === "paid"], ["Cancelled", ({ detail }) => detail === "cancelled"]] },
  { stage: "unconfirmed", name: "Told that the coins aren't here yet", parts: [] },
  {
    stage: "confirmed",
    name: "Coins confirmed",
    parts: [
      ["At once", ({ wait }) => wait === "at once"],
      ["Within a minute", ({ wait }) => wait === "within a minute"],
      ["Later", ({ wait }) => wait === "later"],
    ],
  },
  {
    stage: "sprite",
    name: "Sprite after paying",
    parts: [["Made", ({ detail }) => detail === "made"], ["Failed", ({ detail }) => detail === "failed"], ["Photo turned down", ({ detail }) => detail === "refused"]],
  },
  { stage: "sign-in", name: "Guest signed in afterwards", parts: [] },
];

const TIMES = ["week", "month", "ever"] as const;

/** Every stage of buying coins with how many attempts got there, and the newest attempts one by one. */
export function CountsView({ counts, newest }: { counts: Count[]; newest: Attempt[] }) {
  const sum = (time: (typeof TIMES)[number], of: (count: Count) => boolean) => counts.filter(of).reduce((total, count) => total + count[time], 0);
  return (
    <Lineup title="Counts" text="The percentages are of all attempts. Times are UTC.">
      <div className={`${look.policy} ${styles.counts}`}>
        <table>
          <thead>
            <tr>
              <th scope="col">Attempts to buy coins</th>
              <th scope="col">7 days</th>
              <th scope="col">30 days</th>
              <th scope="col">Ever</th>
            </tr>
          </thead>
          {ROWS.map(({ stage, name, parts }) => {
            const here = (count: Count) => count.stage === stage;
            return (
              <tbody key={stage}>
                <tr>
                  <th scope="row">{name}</th>
                  {TIMES.map((time) => (
                    <td key={time}>
                      {sum(time, here)}
                      {stage === "start" ? null : <small>{share(sum(time, here), sum(time, (count) => count.stage === "start"))}</small>}
                    </td>
                  ))}
                </tr>
                {parts.map(([part, is]) => (
                  <tr key={part} className={styles.part}>
                    <th scope="row">{part}</th>
                    {TIMES.map((time) => (
                      <td key={time}>{sum(time, (count) => here(count) && is(count))}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
        <h2>Newest attempts</h2>
        {newest.length ? null : <p>No attempts yet.</p>}
        <ol className={styles.newest}>
          {newest.map(({ began, steps }, i) => (
            <li key={i}>
              <time dateTime={`${began.replace(" ", "T")}Z`}>{began}</time>
              <ol>
                {steps.map((step) => (
                  <li key={step.stage}>
                    {named(step)} <small>{Math.max(0, Math.round(step.seconds))} s</small>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>
      </div>
    </Lineup>
  );
}

const share = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "");

/** One stage of one attempt: its name and what is known of it. */
function named({ stage, detail, photo, pack, guest }: Attempt["steps"][number]): string {
  const { name } = ROWS.find((row) => row.stage === stage)!;
  const more = [detail, photo === null ? "" : photo ? "photo" : "no photo", pack === null ? "" : `${pack} coins`, guest === null ? "" : guest ? "guest" : "member"].filter(Boolean);
  return more.length ? `${name}: ${more.join(", ")}` : name;
}
