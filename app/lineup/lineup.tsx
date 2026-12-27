"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import type { Look } from "@/lib/look";
import type { Pair } from "@/lib/pairs";
import type { Palette } from "@/lib/pixel";
import { Edge } from "./edge";
import { Figure } from "./figure";
import plain from "./lineup.module.css";
import { Art } from "./pixel/art";
import paint from "./pixel/pixel.module.css";
import { Scene } from "./pixel/scene";

/** The pixel look. `em` is how many of the font's own pixels make its size. */
export type Pixel = { colors: Palette; night: boolean; font: string; em: number };

/** The class names of a part, those of the pixel look on top. */
export const classes = (pixel: unknown) => (part: string) => (pixel ? `${plain[part] ?? ""} ${paint[part] ?? ""}` : plain[part]);

type Props = {
  look: Look;
  pixel?: Pixel;
  /** The people in the row, the ones nearest the visitor's place first. */
  pairs: Pair[];
  you: { photo?: string; sprite?: string; busy?: boolean };
  /** What sits at the right of the header. */
  account?: ReactNode;
  title: string;
  text?: string;
  /** Whether the title says that something went wrong. */
  problem?: boolean;
  /** Opens the photo picker from the empty frame. The button below does the same for the keyboard. */
  onFrame?: () => void;
  children?: ReactNode;
};

/** The one screen: a row of people, each a photo with its sprite, and a place in the middle for the visitor. */
export function Lineup({ look, pixel, pairs, you, account, title, text, problem, onFrame, children }: Props) {
  const place = useRef<HTMLDivElement>(null);
  const people = pairs.slice(0, look.people);
  const left = people.filter((_, i) => i % 2).reverse();
  const right = people.filter((_, i) => i % 2 === 0);
  const done = !!you.sprite;
  const css = classes(pixel);
  const edge = pixel && (pixel.night ? pixel.colors.text : pixel.colors.cloud);

  useEffect(() => {
    if (look.row === "swipe") place.current?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [look.row, look.people]);

  return (
    <div className={css("page")} style={{ ...variables(look), ...(pixel && pixelVariables(pixel)) }} data-row={look.row} data-side={look.side} data-done={done} data-beside={look.row === "beside" && !you.busy && !done} data-hop={!!you.busy && look.hop} data-headline={look.headline}>
      <header className={css("header")}>
        <span className={css("name")}>SpriteBooth</span>
        {account}
      </header>
      <div className={css("words")} role={problem ? "alert" : undefined} aria-live={problem ? undefined : "polite"} aria-busy={you.busy}>
        <h1>{title}</h1>
        {text && !pixel ? <p>{text}</p> : null}
      </div>
      {pixel ? <Scene colors={pixel.colors} night={pixel.night} size={look.mini} look={look} state={`${title} ${done}`} /> : null}
      <div className={css("row")}>
        <People people={left} from={-left.length} look={look} pixel={pixel} />
        <div ref={place} className={`${css("pair")} ${css("you")}`} data-alone={!you.photo && (you.busy || done)}>
          {you.photo ? (
            <Photo src={you.photo} alt="Your photo" pixel={pixel} />
          ) : (
            <div className={`${css("photo")} ${css("frame")}`} onClick={onFrame} data-opens={!!onFrame}>
              {pixel ? (
                <span className={paint.print}>
                  <Art name="camera" colors={pixel.colors} />
                </span>
              ) : null}
            </div>
          )}
          <span className={css("sprite")}>
            {pixel && !you.photo && !you.busy && !done ? (
              <span className={paint.spot} aria-hidden="true">
                <Art name="down" colors={pixel.colors} />
                <Art name="sign" colors={pixel.colors} />
              </span>
            ) : (
              <Figure sprite={you.sprite} busy={you.busy} photo={you.photo} look={look} edgeColor={edge} />
            )}
          </span>
        </div>
        <People people={right} from={1} look={look} pixel={pixel} />
      </div>
      <div className={css("floor")}>
        {text && pixel ? <p className={css("text")}>{text}</p> : null}
        {children}
      </div>
    </div>
  );
}

function Photo({ src, alt, pixel }: { src: string; alt: string; pixel?: Pixel }) {
  const css = classes(pixel);
  return (
    <span className={css("photo")}>
      <span className={css("print")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the visitor's own file, or an example in its final size */}
        <img src={src} alt={alt} />
      </span>
    </span>
  );
}

/** Examples, for the eye only: the title and the button say what the page does. */
function People({ people, from, look, pixel }: { people: Pair[]; from: number; look: Look; pixel?: Pixel }) {
  const css = classes(pixel);
  const edge = pixel && (pixel.night ? pixel.colors.text : pixel.colors.cloud);
  return (
    <div className={css("people")} data-left={from < 0} aria-hidden="true">
      {people.map(({ photo, sprite, scale }, i) => (
        <div key={photo} className={css("pair")} style={{ "--turn": from + i, "--scale": scale } as CSSProperties}>
          <Photo src={photo} alt="" pixel={pixel} />
          <span className={css("sprite")}>
            <Edge sprite={sprite} look={look} color={edge} />
            {/* eslint-disable-next-line @next/next/no-img-element -- 80 pixels, nothing to optimize */}
            <img src={sprite} alt="" />
          </span>
        </div>
      ))}
    </div>
  );
}

function variables({ colors: { light, dark }, ...look }: Look): CSSProperties {
  const color = (name: keyof typeof light) => `light-dark(${light[name]}, ${dark[name]})`;
  return {
    "--wall": color("wall"),
    "--floor": color("floor"),
    "--ink": color("ink"),
    "--action": color("action"),
    "--action-ink": color("actionInk"),
    "--gap-s": `${look.gap}px`,
    "--gap-w": `${look.gapWide}px`,
    "--photo-s": `${look.photo}px`,
    "--photo-w": `${look.photoWide}px`,
    "--shape": look.shape,
    "--corner": `${look.corner}px`,
    "--mini-s": look.mini,
    "--mini-w": look.miniWide,
    "--yours-s": look.yours,
    "--yours-w": look.yoursWide,
    "--overlap": look.overlap / 100,
    "--drop": `${look.drop}px`,
    "--title-s": `${look.title}px`,
    "--title-w": `${look.titleWide}px`,
    "--hop": `${look.hopTime}ms`,
    "--fade": 1 - look.fade / 100,
    "--move": `${look.move}ms`,
    "--moves": look.moves === "eased" ? "cubic-bezier(0.3, 0, 0.1, 1)" : `steps(${Math.max(2, Math.round(look.move / 90))})`,
    "--reveal": `${look.reveal}ms`,
    "--under": `${look.under}px`,
    "--others": look.others / 100,
    "--others-s": look.othersSprite,
    "--others-w": look.othersSpriteWide,
    "--away-s": `${look.away}px`,
    "--away-w": `${look.awayWide}px`,
  } as CSSProperties;
}

function pixelVariables({ colors: c, night, font, em }: Pixel): CSSProperties {
  return {
    "--pixel-font": font,
    "--em": em,
    "--haze": night ? -0.5 : 0.6,
    "--shadow": night ? 0.65 : 0.4,
    "--ink": c.text,
    "--text": c.text,
    "--soft": c.soft,
    "--line": c.line,
    "--wall": c.paper,
    "--paper": c.paper,
    "--fold": c.fold,
    "--trim": c.fold,
    "--sky-high": c.skyHigh,
    "--shade": c.leafDeep,
    "--coral": c.coral,
    "--coral-dark": c.coralDark,
    "--on-coral": c.onCoral,
    "--coin": c.coin,
    "--on-coin": c.onCoin,
    "--sand": c.sandDark,
  } as CSSProperties;
}
