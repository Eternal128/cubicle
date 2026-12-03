// compact_boundary lines and the scripted runtime's compaction event.
import { describe, expect, it } from "vitest";
import { StreamParser } from "../../src/server/runtime/stream-parser.js";

const line = (o: object) => JSON.stringify(o);

describe("StreamParser compact_boundary", () => {
  it("gives one compaction event, ignoring extra metadata", () => {
    const events = new StreamParser().feed(
      line({ type: "system", subtype: "compact_boundary", session_id: "s", compact_metadata: { trigger: "auto", pre_tokens: 150000 } }),
    );
    expect(events).toEqual([{ type: "compaction" }]);
  });

  it("gives one event per line when compactions repeat", () => {
    const parser = new StreamParser();
    const l = line({ type: "system", subtype: "compact_boundary" });
    expect(parser.feed(l)).toEqual([{ type: "compaction" }]);
    expect(parser.feed(l)).toEqual([{ type: "compaction" }]);
  });

  it("does not treat a system line with a non-string subtype as compaction", () => {
    expect(() => new StreamParser().feed(line({ type: "system", subtype: 5 }))).not.toThrow();
    expect(new StreamParser().feed(line({ type: "system", subtype: 5 }))).not.toContainEqual({ type: "compaction" });
  });

  it("does not treat a non-system line with that subtype as compaction", () => {
    expect(new StreamParser().feed(line({ type: "assistant", subtype: "compact_boundary" }))).not.toContainEqual({ type: "compaction" });
  });

  it("still reads the init line after a compaction", () => {
    const parser = new StreamParser();
    parser.feed(line({ type: "system", subtype: "compact_boundary" }));
    const events = parser.feed(line({ type: "system", subtype: "init", session_id: "abc" }));
    expect(JSON.stringify(events)).toContain("abc");
  });
});
