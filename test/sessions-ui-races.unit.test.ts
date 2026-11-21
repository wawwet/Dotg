import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";

function sendHarness() {
  const source = fs.readFileSync(new URL("../web/ui/screens/sessions.js", import.meta.url), "utf8");
  const body = source.slice(source.indexOf("  async function send(event) {"), source.indexOf("  return html`<section"));
  let finish!: (v: unknown) => void;
  const pending = new Promise(resolve => { finish = resolve; });
  const session = { id: "work-A", botId: "owner", conversationId: "source-A" };
  const dependencies = {
    selected: session, draft: "frozen A message", selection: { current: 1 },
    flights: { current: new Set() }, submissions: { current: new Map() },
    drafts: { current: new Map([[session.id, "frozen A message"], ["work-B", "B draft"]]) },
    setSending: vi.fn(), setError: vi.fn(), setExecutionId: vi.fn(),
    api: vi.fn(() => pending), sessionPath: vi.fn(() => "work-A/prepare"), follow: vi.fn(async () => {}),
  };
  const construct = new Function("d", "const {" + Object.keys(dependencies).join(",") + "}=d;" + body + ";return send;");
  return { d: dependencies, send: construct(dependencies), finish };
}

describe("actual Sessions submit handler race boundaries", () => {
  it("does not stream or attach A controls to B when A prepare finishes after a view switch", async () => {
    const { d, send, finish } = sendHarness();
    const pending = send({ preventDefault() {} });
    expect(d.api).toHaveBeenCalledTimes(1);
    d.selection.current++;
    finish({ conversationId: "lane-A" });
    await pending;
    expect(d.follow).not.toHaveBeenCalled(); expect(d.setExecutionId).not.toHaveBeenCalled();
    expect(d.drafts.current.get("work-B")).toBe("B draft");
    expect(d.flights.current.size).toBe(0);
  });
  it("takes a synchronous per-work lock before prepare so two immediate submits send one input", async () => {
    const { d, send, finish } = sendHarness();
    const first = send({ preventDefault() {} });
    const second = send({ preventDefault() {} });
    expect(d.api).toHaveBeenCalledTimes(1);
    expect(d.setSending).toHaveBeenCalledWith(true);
    finish({ conversationId: "lane-A" });
    await Promise.all([first, second]);
    expect(d.follow).toHaveBeenCalledTimes(1);
    expect(d.follow.mock.calls[0][0]).toEqual(d.selected);
    expect(d.follow.mock.calls[0][1]).toBe("frozen A message");
    expect(d.follow.mock.calls[0][2]).toBe(1);
    expect(typeof d.follow.mock.calls[0][3]).toBe("string");
  });
  it("does not send a frozen draft if the same session's draft was changed during preparation", async () => {
    const { d, send, finish } = sendHarness();
    const pending = send({ preventDefault() {} });
    d.drafts.current.set("work-A", "changed draft");
    finish({ conversationId: "lane-A" }); await pending;
    expect(d.follow).not.toHaveBeenCalled(); expect(d.setExecutionId).not.toHaveBeenCalled();
    expect(d.drafts.current.get("work-A")).toBe("changed draft");
  });
});

