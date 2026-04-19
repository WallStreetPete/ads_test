#!/usr/bin/env node
import { Command } from "commander";
const program = new Command()
  .name("studio")
  .description("ai-ad-studio CLI")
  .addCommand(new Command("actor-create").description("see src/cli/actor-create.ts"))
  .addCommand(new Command("ad-generate").description("see src/cli/ad-generate.ts"))
  .addCommand(new Command("batch").description("see src/cli/batch.ts"))
  .addCommand(new Command("post").description("see src/cli/post.ts"));
program.parseAsync(process.argv);
