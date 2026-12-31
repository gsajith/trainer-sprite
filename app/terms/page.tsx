import type { Metadata } from "next";
import Link from "next/link";
import { groupsOn } from "@/lib/groups";
import { Policy, Support } from "../policy";
import { UPDATED } from "../policy-dates";

export const metadata: Metadata = { title: "Terms" };
export const dynamic = "force-dynamic"; // never built ahead with the build's settings, because the words depend on one

// What it says of coins has to be true of lib/credits.ts and lib/runs.ts, which call them credits.
export default function TermsPage() {
  const groups = groupsOn();
  return (
    <Policy title="Terms" updated={UPDATED.terms[groups ? "on" : "off"].date}>
      <p>These terms apply when you use SpriteBooth. If you don&apos;t agree with them, please don&apos;t use the site.</p>

      <h2>Your age</h2>
      <p>You must be at least 18 to use SpriteBooth.</p>

      <h2>Your photo</h2>
      <ul>
        {groups ? (
          <>
            <li>By uploading a photo, you confirm that you have the right to use it.</li>
            <li>Everyone in the photo has agreed to it. For a child, a parent or guardian has agreed.</li>
          </>
        ) : (
          <>
            <li>Only upload a photo that you have the right to use.</li>
            <li>Only upload a photo of yourself, or of an adult who has agreed to it.</li>
          </>
        )}
        <li>Don&apos;t upload nudity or anything illegal, and don&apos;t use a sprite to harass or impersonate someone.</li>
      </ul>
      <p>
        The photo stays yours. You allow us to use it only to make your sprite, as the <Link href="/privacy">privacy page</Link> describes.
      </p>

      <h2>Your sprite</h2>
      <p>
        You can save, share and post your sprite, and we claim no rights in it. It is generated from your photo, so we can&apos;t promise how closely it will resemble you, or
        that nobody else gets a similar one. Some photos are refused. Without an account, we keep a sprite for 30 days, so save the ones you like.
      </p>

      <h2>Free sprites</h2>
      <p>Free sprites are limited, and we can change or stop them at any time. Don&apos;t use scripts or other tricks to get more.</p>

      <h2>Coins</h2>
      <ul>
        <li>One coin makes one sprite. If a sprite drawing fails, you get the coin back.</li>
        <li>You can buy coins with or without an account. You see the price before you pay, and tax may be added.</li>
        <li>
          Coins you buy without an account stay in the browser you bought them in. To move them to an account, or to get them back if you clear your cookies,
          sign in with the email you paid with.
        </li>
        <li>Coins don&apos;t expire. They can&apos;t be exchanged for money or moved to another account.</li>
        <li>If you delete your account, you lose its unused coins.</li>
      </ul>

      <h2 id="refunds">Refunds</h2>
      <p>
        All sales are final, except where the law requires a refund. Our payment provider sells the coins and handles the payment, the tax and the
        receipt. It can also approve a refund under <a href="https://support.link.com/topics/sold-through-link">its own rules</a>.
      </p>
      <p>
        A refund of any part of the price, or a payment dispute that you win, removes the unused coins of that purchase. If you deleted your account before a
        payment finished, no coins were added, so email us and we&apos;ll refund it.
      </p>

      <h2>No link to any game company</h2>
      <p>SpriteBooth is an independent site. No game company runs, sponsors or endorses it, and it isn&apos;t affiliated with one.</p>

      <h2>The site</h2>
      <p>
        We offer SpriteBooth as it is. It can change, break or close, and we can block anyone who breaks these terms. As far as the law allows, we aren&apos;t
        liable for losses that come from using the site. Nothing here limits rights that the law gives you as a consumer.
      </p>
      <p>If we change these terms, we&apos;ll post the new version here with a new date.</p>

      <h2 id="support">Support</h2>
      <p>
        Email <Support /> with any question about the site, a sprite or a purchase.
      </p>
    </Policy>
  );
}
