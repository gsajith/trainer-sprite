"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { sized } from "@/lib/sprite-size";
import { Edge } from "../lineup/edge";
import { useLook } from "../lineup/lineup";
import { ago } from "../machine/box";
import { MOST } from "../machine/buddy";
import { Icon } from "../machine/icons";
import machine from "../machine/machine.module.css";
import customized from "./customize.png";
import styles from "./tiles.module.css";

type Feature = { title: string; picture: ReactNode; text: ReactNode };

/** What everybody gets without paying. `first` is what the first sprite costs. */
export function FreeTiles({ first }: { first: string }) {
  const all: Feature[] = [
    { title: "Create", picture: <PhotoAndSprite />, text: <>{first} no <span className={styles.whole}>sign-in.</span></> },
    { title: "Save", picture: <SavedList />, text: "Sign in and your sprites stay in your account." },
    { title: "Customize", picture: <Customized />, text: `Edit your sprite's outline, flip, scale, and background. Add a team of up to ${MOST} Pokémon.` },
    { title: "Export", picture: <Download />, text: "Download it as an image or a scalable vector graphic." },
  ];
  return (
    <ul className={styles.tiles}>
      {all.map(({ title, picture, text }) => (
        <li key={title} className={styles.tile}>
          <div className={styles.picture} aria-hidden="true">
            {picture}
          </div>
          <div className={styles.words}>
            <h3>{title}</h3>
            <p>{text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

const LATER = [
  { title: "Edit your sprite", text: "Re-render your sprite in a new pose, or with different clothes." },
  { title: "Animate your sprite", text: "Bring your sprite to life with a looping animation." },
  { title: "Create a trainer card", text: "Customize and export your official trainer card." },
];

/** What isn't out yet, so words without a picture. */
export const Later = () => (
  <ul className={styles.later}>
    {LATER.map(({ title, text }) => (
      <li key={title}>
        <span className={styles.tag}>Coming soon</span>
        <h3>{title}</h3>
        <p>{text}</p>
      </li>
    ))}
  </ul>
);

/** To the machine, until this browser has had its free sprite. */
export const Start = ({ used }: { used: boolean }) =>
  used ? (
    <button type="button" aria-disabled="true" className={`${machine.key} ${machine.other} ${styles.start}`}>
      Free sprite used
    </button>
  ) : (
    <Link href="/" className={`${machine.key} ${machine.other} ${styles.start}`}>
      Claim my free sprite
    </Link>
  );

const fileOf = (name: string) => `/examples/${name}/sprite.png`;

/** An example's sprite with its outline, as the machine shows it. */
function Sprite({ name }: { name: string }) {
  const { look, colors } = useLook();
  return (
    <span className={styles.sprite} style={sized({ width: 80, height: 80 })}>
      <Edge sprite={fileOf(name)} look={look} color={colors.lit} />
      {/* eslint-disable-next-line @next/next/no-img-element -- a sprite is too small to optimize */}
      <img src={fileOf(name)} alt="" />
    </span>
  );
}

const PhotoAndSprite = () => (
  <div className={styles.photo}>
    {/* eslint-disable-next-line @next/next/no-img-element -- an example in its final size */}
    <img src="/examples/jersey/photo.jpg" alt="" />
    <Sprite name="jersey" />
  </div>
);

/** A finished picture with buddies, saved once from the editor, so that opening this page asks the buddies' collection for nothing. A phone's card shows its middle. */
// eslint-disable-next-line @next/next/no-img-element -- a few kilobytes of flat colors, which the optimizer would blur
const Customized = () => <img src={customized.src} alt="" className={styles.customized} />;

const DAY = 24 * 60;

/** As "Your sprites" under the machine (box.tsx). */
const SavedList = () => (
  <div className={styles.saved}>
    {[{ name: "hat", days: 1 }, { name: "sweater", days: 4 }, { name: "beige", days: 9 }].map(({ name, days }) => (
      <span key={name} className={machine.well}>
        <Sprite name={name} />
        <span className={styles.age}>{ago(days * DAY)}</span>
      </span>
    ))}
  </div>
);

/** A sprite as a file. A flat sheet with a cut corner, so that nobody takes it for a key. */
const Download = () => (
  <div className={styles.download}>
    <span className={styles.file}>
      <Sprite name="coat" />
    </span>
    <Icon name="down" className={styles.down} />
  </div>
);

/** A row of people who each have one. */
export const ManySprites = () => (
  <div className={styles.many} aria-hidden="true">
    {["sweater", "jersey", "coat", "beige", "bob", "hat"].map((name) => (
      <Sprite key={name} name={name} />
    ))}
  </div>
);
