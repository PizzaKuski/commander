// Creates the made-up documents used by the demo, before and after Claude's changes.
const fs = require('fs'), path = require('path'), D = require('docx'), Excel = require('exceljs'), Slides = require('pptxgenjs'), { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const S = path.join(__dirname, '../sample');
async function make(which, day, meeting, mk) {
  const dir = path.join(S, which), w = (f, d) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), d); };
  const total = 4200 + mk + 2600 + 1500, eur = n => n.toLocaleString('en') + ' €';
  w('Plan/campaign-plan.md', `# Summer campaign plan\n\nThe campaign introduces the new terrace menu to people who live or work nearby.\n\nLaunch day is ${day}.\n\n## Goals\n\n- Fill the terrace on weekday lunches\n- Get 400 newsletter sign-ups\n- Bring back guests who last visited in spring\n\n## Budget\n\nMarketing has ${eur(mk)} of the ${eur(total)} total. See [the budget](../Budget/budget.xlsx).\n\n## Who does what\n\n| Task | Person |\n|---|---|\n| Menu photos | Aino |\n| Printed flyers | Mikko |\n| Newsletter | Sara |\n`);
  const P = (t, o = {}) => new D.Paragraph({ children: [new D.TextRun(t)], spacing: { after: 160 }, ...o });
  w('Plan/proposal.docx', await D.Packer.toBuffer(new D.Document({ sections: [{ children: [P('Terrace menu campaign', { heading: D.HeadingLevel.TITLE }), P('Proposal for the owners'), P('Why now', { heading: D.HeadingLevel.HEADING_1 }), P('Weekday lunches on the terrace were half full last summer. A short campaign before the holiday season can change that.'), P('What we propose', { heading: D.HeadingLevel.HEADING_1 }), P(`We launch on ${day} with a tasting evening for regular guests. Flyers and a newsletter go out two weeks earlier.`), P(`The campaign costs ${eur(total)}, of which ${eur(mk)} is marketing.`), P('What we need from you', { heading: D.HeadingLevel.HEADING_1 }), P(`Please confirm the budget by ${meeting}.`)] }] })));
  const wb = new Excel.Workbook(), s = wb.addWorksheet('Budget'), t = wb.addWorksheet('Timeline');
  s.columns = [{ width: 24 }, { width: 14 }, { width: 14 }];
  s.addRow(['Item', 'Planned', 'Share']); for (const [n, v] of [['Menu development', 4200], ['Marketing', mk], ['Terrace furniture', 2600], ['Tasting evening', 1500]]) s.addRow([n, v, { formula: `B${s.rowCount + 1}/B6`, result: v / total }]);
  s.addRow(['Total', { formula: 'SUM(B2:B5)', result: total }, { formula: 'SUM(C2:C5)', result: 1 }]);
  s.getColumn(2).numFmt = '#,##0 "€"'; s.getColumn(3).numFmt = '0.0%';
  s.getRow(1).eachCell(c => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDE3F5' } }; }); s.getRow(6).font = { bold: true };
  t.addRow(['Step', 'Date']); t.addRow(['Launch', day]); t.getRow(1).font = { bold: true };
  w('Budget/budget.xlsx', Buffer.from(await wb.xlsx.writeBuffer()));
  const deck = new Slides(), one = deck.addSlide(), two = deck.addSlide();
  one.background = { color: '173323' };
  one.addText('Terrace menu campaign', { x: .6, y: 1.6, w: 8.5, h: 1, fontSize: 40, bold: true, color: 'FFFFFF' }); one.addText(`Launch on ${day}`, { x: .6, y: 2.7, w: 8.5, h: .6, fontSize: 22, color: 'BFE3CC' });
  two.addText('Where the money goes', { x: .6, y: .4, w: 8.5, h: .7, fontSize: 28, bold: true, color: '173323' });
  two.addChart(deck.ChartType.bar, [{ name: 'Budget', labels: ['Menu', 'Marketing', 'Furniture', 'Tasting'], values: [4200, mk, 2600, 1500] }], { x: .6, y: 1.3, w: 8.5, h: 3.8, chartColors: ['2F7D57'], showValue: true });
  w('Plan/owner-slides.pptx', await deck.write({ outputType: 'nodebuffer' }));
  w('Website/landing.html', `<!doctype html><html lang="en"><meta charset="utf-8"><title>Terrace menu</title><style>body{margin:0;font:18px/1.5 Georgia,serif;color:#173323;background:#e7f2ea}main{max-width:560px;padding:72px 40px}h1{font-size:44px;line-height:1.1;margin:0 0 16px}</style><main><h1>Lunch moves outside</h1><p>The new terrace menu opens on ${day}.</p><p>Cold soups, grilled vegetables and bread from our own oven.</p></main></html>`);
  if (which === 'after') return w('Plan/checklist.md', '# Before launch\n\n- [ ] Owners confirm the budget\n- [ ] Menu photos are ready\n- [ ] Flyers go to print\n- [ ] Newsletter is scheduled\n- [ ] Tasting evening invitations are sent\n');
  w('Plan/Meetings/kickoff-notes.md', '# Kick-off notes\n\n- The terrace opens with the new menu\n- Regular guests are invited first\n');
  w('Plan/Meetings/owner-questions.txt', 'Can we add a children\'s menu?\nWho waters the plants?\n');
  w('old-notes.txt', 'Launch in May?\nAsk Mikko about flyers.\n');
  const pdf = await PDFDocument.create(), f = await pdf.embedFont(StandardFonts.Helvetica), pg = pdf.addPage([595, 842]);
  [['Quote for printed flyers', 22], ['Sample document for the Commander demo', 11], ['2,000 flyers, A5, both sides: 310 euros', 13], ['Delivery to the restaurant: 25 euros', 13], ['Total: 335 euros', 13]].forEach(([x, z], i) => pg.drawText(x, { x: 60, y: 760 - i * 36, size: z, font: f, color: rgb(.09, .11, .2) }));
  w('Budget/flyer-quote.pdf', await pdf.save());
}
(async () => { fs.rmSync(S, { recursive: true, force: true }); await make('before', '1 June', '1 May', 5000); await make('after', '15 June', '15 May', 5500); })();
