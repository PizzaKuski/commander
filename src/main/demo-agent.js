// Stands in for Claude in demo mode. The replies are scripted; the file changes are real.
const fs = require('fs'), path = require('path');
const { Agent } = require('./agent');
const wait = ms => new Promise(r => setTimeout(r, ms));
const AFTER = path.join(__dirname, '../../sample/after');

class DemoAgent extends Agent {
  async send(text) {
    this.stopped = false;
    if (this.ran && /undo|back|revert|restore/i.test(text)) {
      const v = (await this.ws.versions()).findLast(x => x.files_changed_by_request.length);
      if (v) { await this.ws.restore(v.version, v.files_changed_by_request); await this.say('Done. Every file is back to how it was before that request.'); }
      else await this.say('There is nothing to undo yet.');
      return this.emit({ type: 'done' });
    }
    if (this.ran) { await this.say('This is demo mode, so I only know one scripted task and how to undo it. Start the app with `npm start` to work with Claude.'); return this.emit({ type: 'done' }); }
    this.ran = true;
    await this.say('I\'ll look through the campaign folder first, then update every document that mentions the date or the budget.');
    for (const f of ['Plan/campaign-plan.md', 'Plan/proposal.docx', 'Budget/budget.xlsx']) await this.tool('Read', f);
    const edits = ['Plan/campaign-plan.md', 'Plan/proposal.docx', 'Budget/budget.xlsx', 'Plan/owner-slides.pptx', 'Website/landing.html', 'Plan/checklist.md'];
    for (const f of edits) if (!this.stopped) await this.tool(f.includes('checklist') ? 'Write' : 'Edit', f, () => fs.copyFileSync(path.join(AFTER, f), path.join(this.cwd, f)));
    if (!this.stopped) {
      await this.tool('Bash', null, () => fs.rmSync(path.join(this.cwd, 'old-notes.txt'), { force: true }), { command: 'rm old-notes.txt', description: 'Remove the outdated notes' });
      await this.say('The launch is now **15 June** everywhere, and the marketing budget is 10% higher.\n\n- `Plan/campaign-plan.md`, `Plan/proposal.docx` and `Plan/owner-slides.pptx` have the new date and budget.\n- `Budget/budget.xlsx` has the new marketing figure, and the total follows it.\n- `Website/landing.html` shows the new date.\n- `Plan/checklist.md` is new and lists what has to happen before launch.\n\nI also removed `old-notes.txt`, because it still described the May launch. If you want it back, just ask.');
    }
    if (!this.stopped) this.emit({ type: 'show', file: edits[1] });
    this.emit({ type: 'done' });
  }
  async say(t) { for (const w of t.match(/\S+\s*/g)) { if (this.stopped) break; this.emit({ type: 'delta', text: w }); await wait(12); } if (!this.stopped) this.emit({ type: 'text', text: t }); }
  async tool(name, file, act, extra) {
    const id = 't' + ++this.n;
    this.emit({ type: 'tool', id, ...this.describe(name, { ...(file && { file_path: path.join(this.cwd, file) }), ...extra }) });
    await wait(180); act?.(); this.emit({ type: 'tool_done', id });
  }
  async stop() { this.stopped = true; }
}
module.exports = { DemoAgent };
