import type { Metadata } from "next";
import Link from "next/link";
import { Policy, Support } from "../policy";

export const metadata: Metadata = { title: "Privacy" };

// Each statement has to be true of the code. A change to what is stored or sent, or for how long, changes this page too.
export default function PrivacyPage() {
  return (
    <Policy title="Privacy" updated="December 27, 2026">
      <h2>Your photo</h2>
      <p>
        We never store your photo. Your browser shrinks it and removes its location data, then sends it to our server. The server holds it in memory while
        your sprite is drawn and drops it when the drawing ends.
      </p>
      <p>Three AI companies receive the photo to make the sprite:</p>
      <ul>
        <li>TypeSafe checks that one person is in it and reads their pose and build.</li>
        <li>Google writes a short description, such as hair, skin tone and clothes.</li>
        <li>OpenAI draws the sprite from the photo and that description.</li>
      </ul>
      <p>
        We don&apos;t send them your name, email address or IP address. We don&apos;t keep the description. Our hosting provider passes the photo on to Google
        and OpenAI, and says it deletes its copy after each request.
      </p>
      <p>These companies can keep their own copy after we have dropped ours:</p>
      <ul>
        <li>
          OpenAI keeps it for up to 30 days to check for abuse, or longer if the law requires it.{" "}
          <a href="https://developers.openai.com/api/docs/guides/your-data">OpenAI&apos;s policy</a>
        </li>
        <li>
          Google keeps it for up to 55 days to check for abuse. <a href="https://ai.google.dev/gemini-api/docs/usage-policies">Google&apos;s policy</a>
        </li>
        <li>
          TypeSafe doesn&apos;t publish a fixed period. <a href="https://typesafe.ai/legal/data-processing">TypeSafe&apos;s policy</a>
        </li>
      </ul>
      <p>All three say that they don&apos;t train their AI models on photos sent this way.</p>

      <h2>What we keep</h2>
      <ul>
        <li>
          <b>Your sprite.</b> We keep it for 30 days. After that nobody can open it, and a daily cleanup deletes it.
        </li>
        <li>
          <b>A code made from the photo file.</b> It is how we avoid drawing the same photo twice. It recognizes the file and not your face, and it
          can&apos;t be turned back into the photo. It is deleted with the sprite.
        </li>
        <li>
          <b>A code made from your IP address.</b> We use it to count free sprites and to stop abuse. We keep it for up to 90 days, and never store the
          address itself.
        </li>
        <li>
          <b>A record of each drawing.</b> It has a random ID, the type of sprite, the start time and what the drawing cost us. For a sprite made with a coin,
          it also says which purchase the coin came from. This record stays after the sprite is deleted. If a drawing fails, we also keep the reason for about
          a day.
        </li>
        <li>
          <b>Your account, if you make one.</b> We keep your email address, and your Google account ID if you sign in with Google. Google also sends us your name
          and picture, which we don&apos;t keep. While you are signed in, your sprites are linked to your account.
        </li>
        <li>
          <b>Your sign-in emails.</b> To limit how many go to one address, we keep a code made from it for about a day. A link you never use is deleted within
          about a day too.
        </li>
        <li>
          <b>Your purchases.</b> We keep the checkout&apos;s ID, the number of coins, the date, and whether it was refunded. We never see your card details.
        </li>
        <li>
          <b>Your messages to support.</b> We keep them until you ask us to delete them.
        </li>
      </ul>

      <h2>Cookies</h2>
      <p>
        One cookie lets this browser find the sprites it made. If you sign in, another keeps you signed in. While the site is in early access, a third remembers
        that you entered the access code. We have no ads and no tracking or analytics cookies.
      </p>

      <h2>Who else receives your data</h2>
      <ul>
        <li>Our hosting provider runs the site, so everything you send passes through it. Its logs can include your IP address, your browser and the pages you open.</li>
        <li>Our database provider stores everything listed under &quot;What we keep&quot;, except your messages to support.</li>
        <li>Our email provider receives your email address and the sign-in email we send you. It also receives the messages you send to support and forwards them to our own mailbox.</li>
        <li>
          Stripe sells the coins through its service Link. We send it your email address and an account ID, and you give it your payment details. It keeps its own
          records of the sale. <a href="https://stripe.com/privacy">Stripe&apos;s policy</a>
        </li>
        <li>
          Google learns that you use this site if you sign in with Google. <a href="https://policies.google.com/privacy">Google&apos;s policy</a>
        </li>
      </ul>
      <p>
        We don&apos;t sell your data, and we don&apos;t share it with anyone else unless the law requires it. Some of these companies handle data outside your
        country, including in the United States. Your data travels to us and to them over encrypted connections.
      </p>

      <h2>Who can see your sprite</h2>
      <p>Each sprite has its own page. Anyone with its link can see and save the sprite. We don&apos;t list these pages anywhere, and we ask search engines to skip them.</p>

      <h2 id="delete">Delete a sprite or your account</h2>
      <p>
        To delete a sprite, open its page in the browser you made it with and press Delete. If you have cleared that browser&apos;s cookies, email us the
        page&apos;s link and we&apos;ll delete it.
      </p>
      <p>
        To delete your account, open <Link href="/account">your account</Link> and press &quot;Delete your account&quot;. That deletes your email address, your
        purchase records and every sprite you made while signed in. Unused coins go with it.
      </p>
      <p>
        The bare record of each drawing stays, and so does the code made from your IP address until its 90 days are over. Our database provider&apos;s backups can
        hold deleted data for a short time.
      </p>

      <h2 id="support">Questions and requests</h2>
      <p>
        Email <Support /> to ask a question, get a copy of your data, or have it corrected or deleted. SpriteBooth is for adults. If someone under 18 has used it,
        tell us and we&apos;ll delete their data.
      </p>
      <p>
        See also our <Link href="/terms">terms</Link>.
      </p>
    </Policy>
  );
}
