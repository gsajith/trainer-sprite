// For tests: every table as a deploy makes it (scripts/migrate.mjs), empty.
import { readFileSync } from "node:fs";

export const SCHEMA = ["drop schema public cascade; create schema public;", ...["match", "auth", "credits"].map((name) => readFileSync(`db/${name}.sql`, "utf8"))].join("\n");
