// Runs one Claude conversation through the Claude Agent SDK and turns its messages into
// simple events for the chat.
const fs = require('fs'), path = require('path');
const { subscriptionEnv, billingProblem, canSandbox, documentTools, folderOptions, forbidden, decide } = require('./limits');
const claude = require('./claude');

const STYLE = `The person you are helping uses a desktop app with a chat, a file tree and a document viewer. They are not a developer.
Write in plain language. Avoid terminal commands, code and technical terms unless they ask for them.
Whenever you mention a file, write its path relative to the working folder in backticks, for example \`Plan/budget.xlsx\`, because the app turns it into a link.
The app marks every file change by itself, so summarise what changed and why instead of pasting whole files.
The person does everything by asking you: the app has no buttons for editing, undoing or opening files.
- To undo or bring back anything, use list_versions and restore_files, never your own memory of the content. To undo your last change, restore the version from before the request that made it.
- You may do anything inside the working folder without asking. Everything outside it is off limits, so don't try.
- Commands can use the internet when you name the websites they need in the command's allowed_domains.
- Some risky actions are blocked automatically. If that happens, say in plain words what you couldn't do, and carry on with the rest.
- To show a file, use show_document. Do it when they ask to see one, and when your work ends with one main document.`;
const tools = documentTools();
const DOCS = tools ? `\n- To change Word, Excel, PowerPoint or PDF files, use ${path.join(tools, 'bin/python3')}, which already has python-docx, openpyxl, python-pptx and pypdf. Change only what is needed and keep the formatting. Leave no scripts or extra files in the folder.` : '';
const REFUSED = 'Not possible in this app. You can only change visible files inside the working folder.';

class Agent {
  constructor(ws, emit, sessionId) {
    Object.assign(this, { ws, cwd: ws.root, emit, sessionId, inbox: [], n: 0 });
  }

  async *input() {
    if (!await this.cleared) return;
    while (!this.closed) {
      while (this.inbox.length) yield this.inbox.shift();
      if (this.closed) return;
      await new Promise(r => (this.wake = r));
    }
  }

  send(text) {
    this.inbox.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null });
    this.wake?.();
    if (!this.running) this.running = this.loop();
  }

  // Tools that let Claude do what buttons would do elsewhere.
  async tools() {
    const { createSdkMcpServer, tool } = await import('@anthropic-ai/claude-agent-sdk'), { z } = await import('zod');
    const safe = fn => async a => { try { return { content: [{ type: 'text', text: await fn(a) }] }; } catch (e) { return { isError: true, content: [{ type: 'text', text: String(e.message) }] }; } };
    return createSdkMcpServer({ name: 'commander', alwaysLoad: true, tools: [
      tool('list_versions', 'List earlier versions of the folder. Each version is the folder as it was just before one of the person\'s requests, with the files that request changed. The last version is from just before the current request.', {}, safe(async () => JSON.stringify(await this.ws.versions(), null, 1))),
      tool('restore_files', 'Put files back exactly as they were in an earlier version from list_versions. A file that did not exist in that version is removed.', { version: z.number().int(), files: z.array(z.string()).min(1).describe('Paths relative to the working folder') }, safe(async a => (await this.ws.restore(a.version, a.files)).join('\n'))),
      tool('show_document', 'Open a file from the working folder in the viewer on the right.', { file: z.string().describe('Path relative to the working folder') }, safe(async a => {
        const p = this.ws.abs(a.file); if (!fs.existsSync(p)) throw new Error('That file does not exist'); this.emit({ type: 'show', file: this.rel(p) }); return 'Shown'; }))
    ] });
  }

  async loop() {
    let clear, again;
    this.ended = false;
    this.cleared = new Promise(r => (clear = r));
    try {
      const { file, state } = await claude.find();
      if (state !== 'ok') return this.need(state);
      const { query } = await import('@anthropic-ai/claude-agent-sdk');
      this.q = query({
        prompt: this.input(),
        options: {
          cwd: this.cwd,
          pathToClaudeCodeExecutable: file,
          resume: this.sessionId,
          env: subscriptionEnv(),
          ...folderOptions(this.cwd),
          includePartialMessages: true,
          systemPrompt: { type: 'preset', preset: 'claude_code', append: STYLE + DOCS },
          mcpServers: { commander: await this.tools() },
          allowedTools: ['mcp__commander__list_versions', 'mcp__commander__restore_files', 'mcp__commander__show_document'],
          hooks: { PreToolUse: [{ hooks: [async i => forbidden(this.cwd, i.tool_name, i.tool_input)
            ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REFUSED } } : {}] }] },
          canUseTool: async (tool, input) => decide(this.cwd, tool, input) === 'allow' ? { behavior: 'allow' } : { behavior: 'deny', message: REFUSED }
        }
      });
      // Nothing is sent before the sign-in is known to be a subscription.
      const problem = billingProblem(await this.q.accountInfo());
      if (problem) { this.q.close(); return this.need(problem); }
      clear(true);
      if (!canSandbox() && !this.told) { this.told = true; this.emit({ type: 'notice', code: 'no_commands' }); }
      for await (const m of this.q) this.handle(m);
    } catch (e) {
      const text = String(e.message || e);
      // Claude Code deletes old conversations. Start a new one and send the same message there.
      again = !this.closed && this.sessionId && /No conversation found/i.test(text);
      if (again) { this.sessionId = undefined; this.emit({ type: 'session' }); this.emit({ type: 'notice', code: 'forgot' }); }
      else if (!this.closed && !this.ended) this.emit({ type: 'error', text });
    } finally {
      clear(false);
      this.sweep();
      this.running = again ? this.loop() : null;
      if (!again && !this.closed) this.emit({ type: 'done' });
    }
  }

  // Something has to be set up first: 'install', 'update', 'signed_out' or 'api_billing'.
  // The app keeps the message and sends it again afterwards.
  need(what) { this.inbox = []; this.emit({ type: 'need', what }); }

  handle(m) {
    if (m.session_id && m.session_id !== this.sessionId) { this.sessionId = m.session_id; this.emit({ type: 'session', id: m.session_id }); }
    if (m.parent_tool_use_id) return;
    if (m.type === 'system' && m.subtype === 'init' && m.permissionMode !== 'auto' && canSandbox() && !this.told) { this.told = true; this.emit({ type: 'notice', code: 'no_auto' }); }
    if (m.type === 'stream_event') {
      const d = m.event.delta;
      if (m.event.type === 'content_block_delta' && d.type === 'text_delta') this.emit({ type: 'delta', text: d.text });
    } else if (m.type === 'assistant') {
      if (['authentication_failed', 'oauth_org_not_allowed'].includes(m.error)) { this.need('signed_out'); this.ended = true; return this.q.close(); }
      if (m.error) return this.emit({ type: 'error', code: m.error, text: (m.message.content || []).map(b => b.text || '').join(' ') });
      for (const b of m.message.content) {
        if (b.type === 'text') this.emit({ type: 'text', text: b.text });
        if (b.type === 'tool_use') this.emit({ type: 'tool', id: b.id, ...this.describe(b.name, b.input) });
      }
    } else if (m.type === 'user' && Array.isArray(m.message.content)) {
      for (const b of m.message.content) if (b.type === 'tool_result') this.emit({ type: 'tool_done', id: b.tool_use_id, failed: !!b.is_error });
    } else if (m.type === 'result') {
      if (m.subtype !== 'success') this.emit({ type: 'error', text: 'Claude stopped before finishing.' });
      this.emit({ type: 'done' });
    }
  }

  rel(p) {
    const r = path.relative(this.cwd, path.resolve(this.cwd, p));
    return r.startsWith('..') ? null : r.split(path.sep).join('/');
  }

  describe(tool, input = {}) {
    const raw = input.file_path || input.notebook_path;
    const file = raw && this.rel(raw);
    const kind = { Read: 'read', Edit: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit', Write: 'write', Bash: 'command', PowerShell: 'command',
      Glob: 'search', Grep: 'search', WebSearch: 'web', WebFetch: 'web' }[tool] || 'other';
    return { kind, tool, file: file || undefined, detail: String(input.description || input.query || input.url || input.pattern || '').slice(0, 300) };
  }

  async stop() { try { await this.q?.interrupt(); } catch {} }
  close() { this.closed = true; this.wake?.(); try { this.q?.close?.(); } catch {} this.sweep(); }
  // The engine leaves empty hidden folders behind. rmdir only removes a folder that is empty.
  sweep() { for (const d of ['.claude/.cc-writes', '.claude']) try { fs.rmdirSync(path.join(this.cwd, d)); } catch {} }
}
module.exports = { Agent };
