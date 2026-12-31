import type { Metadata } from "next";
import Link from "next/link";
import { groupsOn } from "@/lib/groups";
import { Policy, Support } from "../policy";
import { UPDATED } from "../policy-dates";

export const metadata: Metadata = { title: "Privacy" };
export const dynamic = "force-dynamic"; // never built ahead with the build's settings, because the words depend on one

// Each statement has to be true of the code. A change to what is stored or sent, or for how long, changes this page too.
// It says what happens and not how, and names no provider (ADR 0002).
export default function PrivacyPage() {
  return (
    <Policy title="Privacy" updated={UPDATED.privacy[groupsOn() ? "on" : "off"].date}>
      <h2>Your photo</h2>
      <p>
        We remove your photo&apos;s location data in your browser and then send it to our server, where it&apos;s used to generate your sprite artwork. It&apos;s deleted
        immediately afterwards, also when we can&apos;t use it.
      </p>
      <p>If you buy coins with a photo chosen, the photo waits in your browser until you&apos;re back from paying.</p>
      <p>The outside services that check the photo and help make the sprite also receive it, and may keep their own copy for some time. We don&apos;t send them your name, email address or IP address.</p>

      <h2>What we keep</h2>
      <ul>
        <li>
          <b>Your sprite.</b> If you&apos;re signed in, we keep it until you delete it or your account. If you&apos;re not, we delete it after 30 days. While we draw your sprite, and for as long as we keep it, we also keep a code that recognizes the same photo file but can&apos;t show the photo.
        </li>
        <li>
          <b>A basic record of each drawing.</b> It says things like when it was made and what it cost us, and it stays after the sprite is deleted.
        </li>
        <li>
          <b>Your account, if you make one.</b> We keep your email address, your sign-in, and which sprites and purchases are yours. If you sign in with Google,
          we don&apos;t keep your name or picture. If you ask for a sign-in email and don&apos;t use it, we delete your address within a few days.
        </li>
        <li>
          <b>Coins you buy without an account.</b> We keep the email address you paid with, so that you can move the coins to an account, and a code that
          recognizes your browser. We delete the address once you sign in with it, use up the coins or get a refund. The rest of the purchase record stays.
        </li>
        <li>
          <b>The steps of buying coins.</b> To see where buying goes wrong, we note each step from running out of coins to paying, making a sprite right after, and
          signing in. A note says which pack it was, whether you were signed in and whether you had chosen a photo. It has no photo, email address or name in it. A
          random number connects the steps of one purchase. We don&apos;t use a cookie or the code for your browser for this. These notes stay. Our analytics
          provider gets them too, and they can lead to the recording of that visit.
        </li>
        <li>
          <b>Protection against abuse.</b> To count free sprites and limit misuse, we keep a scrambled form of your IP address, and of your email address if you
          sign in by email, for up to 90 days. For the same time, we remember that your browser has had its free sprite. We also count, for a day, how many photos it sends.
        </li>
        <li>
          <b>Your messages to support.</b> We keep them until you ask us to delete them.
        </li>
      </ul>

      <h2>Cookies</h2>
      <p>We use cookies to remember which sprites and coins are yours, whether you&apos;ve had your free sprite, and that you are signed in. We have no ads and no tracking or analytics cookies.</p>

      <h2>Who else receives your data</h2>
      <p>The companies that run parts of the site for us receive what they need to do it:</p>
      <ul>
        <li>The outside services that check the photo and help make the sprite receive it, as described above.</li>
        <li>Our hosting provider handles every visit, so its logs can include your IP address, your browser and the pages you open.</li>
        <li>Our database provider stores your sprites, account and purchase records.</li>
        <li>
          Our analytics provider records visits to our pages, so we can see what works and what does not: what is on the page, and where you click and scroll.
          Photos and sprites are left out, and what you type is hidden. It stores nothing in your browser. It also learns which pages you open, which site or link brought you here, your country, language, device, browser and window size, and whether you
          opened our site inside another app. It sees the steps you take, such as choosing a photo, making, saving or sharing a sprite, signing in or buying,
          and errors the page runs into. We don&apos;t send it your IP address. Our server also tells it how each drawing went and
          what it cost, and when a limit is reached, a checkout does not open or a sign-in email is not sent. Those notes have no photo, sprite, name,
          email address or IP address in them.
        </li>
        <li>Our email provider delivers sign-in emails and the messages you send to support.</li>
        <li>
          Our payment provider receives your email address and payment details from you. From us it receives your email address and an account ID if you&apos;re
          signed in, or a code for your browser if you aren&apos;t, the random number of your purchase and which site or link brought you here. We never see your card details.
        </li>
        <li>If you sign in with Google, Google knows that you signed in here.</li>
      </ul>
      <p>
        When a finished sprite shows, your browser gets a small icon from an outside collection. If you add a Pokémon, it also gets the list and the pictures
        from there. The companies that host the collection receive your IP address and see that the request comes from our site. Your photo and your sprite
        aren&apos;t sent.
      </p>
      <p>
        We don&apos;t sell your data, and we don&apos;t share it with anyone else unless the law requires it. Some of these companies handle data outside your
        country, including in the United States. Your data travels over encrypted connections.
      </p>

      <h2>Who can see your sprite</h2>
      <p>Anyone with the link to your sprite&apos;s page can see and save the sprite. We don&apos;t list these pages, and we ask search engines to skip them.</p>

      <h2 id="delete">Delete a sprite or your account</h2>
      <p>
        To delete a sprite, open its page in the browser you made it with, or while signed in to its account, and press Delete. If that doesn&apos;t work, email us the page&apos;s link.
      </p>
      <p>
        To delete your account, open <Link href="/account">your account</Link> and press &quot;Delete your account&quot;. That deletes your email address and
        every sprite in your account, and takes your account off your purchase records. You lose any unused coins.
      </p>
      <p>
        The basic record of each drawing stays, and so does a payment code for each purchase, so that no payment counts twice. The protection against abuse runs
        out as described above. Backups can hold deleted data for a short time, and
        our payment provider keeps its own record of each sale.
      </p>

      <h2 id="support">Questions and requests</h2>
      <p>
        Email <Support /> to ask a question, get a copy of your data, or have it corrected or deleted. SpriteBooth is for adults.{" "}
        {groupsOn() && "A photo you upload can show children. We handle it the same way as any other photo. "}
        If someone under 18 has used SpriteBooth, tell us and we&apos;ll delete their data.
      </p>
      <p>
        See also our <Link href="/terms">terms</Link>.
      </p>
    </Policy>
  );
}
