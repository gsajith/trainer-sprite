import type { ReactNode } from "react";
import { prerender } from "react-dom/static.edge";

/** Like `renderToStaticMarkup`, for a page with parts that wait for something. For tests. */
export async function markup(page: ReactNode): Promise<string> {
  const { prelude } = await prerender(page);
  return (await new Response(prelude).text()).replace(/<!--.*?-->|<link rel="(expect|preload)"[^>]*>|<template[^>]*><\/template>/g, "").replace(/<script.*?<\/script>/gs, "");
}
