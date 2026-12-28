/**
 * Whether one sprite may show two to four people, children too. Everything that differs asks this. Off unless GROUP_SPRITES
 * is exactly "1", so that a value meant as "no" doesn't switch it on. Server only: a page passes the answer on to the browser.
 */
export const groupsOn = () => process.env.GROUP_SPRITES === "1";
