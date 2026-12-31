// The look of every email the site writes itself. A forwarded support message keeps its sender's own.
import { PALETTES } from "./palette";

export const SUPPORT = "support@spritebooth.com";

const { day, night } = PALETTES;
// Figtree shows only where the reader has it: an email that loads a font would tell the font's host who opened it.
const FONT = "Figtree,system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";

/** Text for the HTML below. What an outsider wrote has to go through it. */
export const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export const paragraph = (html: string) => `<p style="margin:0 0 20px;word-break:break-word">${html}</p>`;
export const small = (html: string) => `<p class="soft" style="margin:0 0 12px;font-size:14px;color:${day.soft};word-break:break-word">${html}</p>`;
export const link = (href: string, text = href) => `<a class="text" href="${escaped(href)}" style="color:${day.text};word-break:break-all">${escaped(text)}</a>`;

/** The site's red key. Its shadow is a thicker lower border, because some mail apps drop shadows. */
export const button = (href: string, text: string) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-collapse:separate"><tr><td class="rim" bgcolor="${day.coral}" style="background:${day.coral};border:3px solid ${day.rim};border-bottom-width:9px;border-radius:16px">
<a href="${escaped(href)}" style="display:inline-block;padding:14px 32px;font:800 20px/1 ${FONT};letter-spacing:0.02em;text-transform:uppercase;color:${day.lit};text-decoration:none">${escaped(text)}</a>
</td></tr></table>`;

/**
 * Tables and inline styles, because Gmail and Outlook drop most other layout. The inline colors are the day's. Mail
 * apps that know dark mode take the night's from the style sheet, and the others darken the day's by themselves.
 * The name is a picture of the site's pixel letters, and its alt text looks alike without it.
 */
export const emailHtml = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escaped(title)}</title>
<style>
:root{color-scheme:light dark}
@media (prefers-color-scheme:dark){
.sky{background:${night.sky}!important}
.paper{background:${night.paper}!important}
.rim{border-color:${night.rim}!important}
.text{color:${night.text}!important}
.soft{color:${night.soft}!important}
}
</style>
</head>
<body class="sky" style="margin:0;background:${day.sky}">
<table role="presentation" class="sky" width="100%" cellpadding="0" cellspacing="0" bgcolor="${day.sky}" style="background:${day.sky}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
<tr><td style="padding:0 0 16px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:separate"><tr><td class="rim" bgcolor="${day.coral}" style="padding:8px 14px 10px;background:${day.coral};border:3px solid ${day.rim};border-radius:14px">
<img src="https://spritebooth.com/email/name.png" width="173" height="32" alt="SpriteBooth" style="display:block;border:0;font:800 24px/32px ${FONT};color:${day.lit}">
</td></tr></table>
</td></tr>
<tr><td class="paper rim text" bgcolor="${day.paper}" style="padding:28px 24px 16px;background:${day.paper};border:3px solid ${day.rim};border-radius:16px;font:16px/1.5 ${FONT};color:${day.text}">
<h1 style="margin:0 0 8px;font-size:26px;font-weight:800;line-height:1.2">${escaped(title)}</h1>
${body}
${small(`Questions? Write to <a class="soft" href="mailto:${SUPPORT}" style="color:${day.soft}">${SUPPORT}</a>.`)}
</td></tr></table>
</td></tr></table>
</body>
</html>`;
