import { whoIsHere } from "@/app/who";
import { NoSprite } from "./no-sprite";

export default async function NotFound() {
  return <NoSprite account={await whoIsHere()} />;
}
