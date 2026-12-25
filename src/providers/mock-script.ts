/**
 * Scripted turns for the mock agent, used for demos and screenshots.
 *
 * Set CREWBASE_MOCK_SCRIPT to a JSON file with an array of turns:
 *   { "bot": "forge", "when": "pricing table", "steps": [ ... ], "reply": "Done." }
 * A turn plays when it is that bot's run (CREWBASE_MOCK_BOT, taken from the system prompt) and the latest request contains `when`.
 * Steps: { "tool": "Bash", "input": {...}, "output": "...", "ms": 600 } runs a tool;
 * { "approval": { "tool": "Bash", "summary": "npm install x", "input": {...} }, "denied": "reply if denied" }
 * asks the person first; { "think": 900 } pauses. Plain JavaScript, inlined into the mock scripts.
 */
export const MOCK_SCRIPT_JS = String.raw`
function loadMockScript() {
  const file = process.env.CREWBASE_MOCK_SCRIPT;
  if (!file) return [];
  try { return JSON.parse(require("node:fs").readFileSync(file, "utf8")); } catch { return []; }
}
function pickMockEntry(prompt, lastRequest) {
  const req = String(lastRequest || "").toLowerCase();
  return loadMockScript().find((e) =>
    (!e.bot || e.bot === process.env.CREWBASE_MOCK_BOT || prompt.includes("(@" + e.bot + ")")) && req.includes(String(e.when || "").toLowerCase())
  ) || null;
}
async function playMockEntry(entry, prompt, io) {
  let n = 0;
  let reply = entry.reply || "";
  for (const step of entry.steps || []) {
    if (step.think) { await io.sleep(step.think); continue; }
    if (step.approval) {
      const decision = await io.approve(step.approval);
      if (decision !== "allow") { reply = step.denied || "Understood, I'll leave that out."; break; }
      continue;
    }
    if (step.tool) {
      const id = "s" + (++n);
      io.out({ type: "tool", id, name: step.tool, input: step.input || {} });
      await io.sleep(step.ms == null ? 700 : step.ms);
      io.out({ type: "tool_result", id, output: step.output || "", is_error: Boolean(step.error) });
      await io.sleep(120);
    }
  }
  for (const word of reply.split(/(\s+)/)) {
    io.out({ type: "text", text: word });
    await io.sleep(entry.wordMs == null ? 14 : entry.wordMs);
  }
  io.out({ type: "result", text: reply, input_tokens: Math.round(prompt.length / 3) + (entry.inputTokens || 2400), output_tokens: reply.length + (entry.outputTokens || 600) });
}
`;
