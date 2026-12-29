/** Whether this member runs the site. Without OWNER_EMAIL nobody does. Every member's address was checked (lib/auth/auth.ts). */
export function isOwner(member: { email: string }): boolean {
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  return !!owner && member.email.toLowerCase() === owner;
}
