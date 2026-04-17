import { describe, expect, test } from "bun:test";
import { createOutputLineBuffer } from "../src/deploy-runner.js";

describe("createOutputLineBuffer", () => {
  test("emits newline-delimited output", () => {
    const lines: string[] = [];
    const buffer = createOutputLineBuffer((line) => lines.push(line));

    buffer.push("first line\nsecond line\n");

    expect(lines).toEqual(["first line", "second line"]);
  });

  test("emits carriage-return-delimited output", () => {
    const lines: string[] = [];
    const buffer = createOutputLineBuffer((line) => lines.push(line));

    buffer.push("step 1\rstep 2\r");

    expect(lines).toEqual(["step 1", "step 2"]);
  });

  test("reassembles split chunks and flushes the final partial line", () => {
    const lines: string[] = [];
    const buffer = createOutputLineBuffer((line) => lines.push(line));

    buffer.push("#1 buil");
    buffer.push("ding\r#2 done");
    buffer.flush();

    expect(lines).toEqual(["#1 building", "#2 done"]);
  });

  test("strips ansi control sequences before emitting", () => {
    const lines: string[] = [];
    const buffer = createOutputLineBuffer((line) => lines.push(line));

    buffer.push("\u001b[2K#3 [1/2] FROM scratch\r");

    expect(lines).toEqual(["#3 [1/2] FROM scratch"]);
  });
});
