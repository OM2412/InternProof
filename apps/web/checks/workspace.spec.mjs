import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeOpportunity } from '../../../src/analyze-opportunity.ts'
import { analyzePastedOpportunity, splitEvidence } from '../src/features/workspace/analyzer-adapter.ts'
import { applyEditorChange, editorDisplay, replaceEditorRange } from '../src/features/workspace/editor-text.ts'
import { applicationIdentity, changeApplicationStatus, createApplication, editApplication, normalizeApplication } from '../src/features/workspace/application.ts'
import { localDateKey, summarizeWorkspace } from '../src/features/workspace/workspace-summary.ts'
import { serializeWorkspaceExport } from '../src/features/workspace/data-export.ts'

test('the browser adapter returns the canonical classification and explanation', () => {
  const examples = [
    ['Please pay a registration fee to apply.', 'payment demand'],
    ['We never charge an application fee.', 'no-fee statement'],
    ['Interns will receive a monthly stipend of ₹5,000.', 'stipend offer'],
    ['This is an optional paid course.', 'paid course'],
    ['Recruiter: details tomorrow.', 'insufficient evidence'],
    ['Amount: ₹500.', 'insufficient evidence'],
  ]
  for (const [source, expected] of examples) {
    const result = analyzePastedOpportunity(source)
    assert.equal(result.kind, expected)
    assert.deepEqual(result, analyzeOpportunity(source))
  }
})

test('highlights only the precise UTF-16 span, preserving emoji, Hindi, whitespace and line breaks', () => {
  const before = '  🌙 भर्ती\r\nनमस्ते 👋🏽\nइंटर्नशिप के लिए '
  const highlight = '₹५०० रजिस्ट्रेशन फीस देनी होगी'
  const after = '।\nधन्यवाद 🌼  '
  const source = before + highlight + after
  const analysis = analyzePastedOpportunity(source)
  assert.equal(analysis.kind, 'payment demand')
  assert.deepEqual(analysis.evidence, { start: before.length, end: before.length + highlight.length, text: highlight })
  assert.deepEqual(splitEvidence(source, analysis.evidence), { before, highlight, after })
  assert.deepEqual(splitEvidence(source, null), { before: source, highlight: '', after: '' })
})

test('textarea editing and paste preserve original line endings outside the edited range', () => {
  const original = '🌙\r\nनमस्ते\rइंटर्नशिप'
  const display = '🌙\nनमस्ते\nइंटर्नशिप'
  assert.equal(editorDisplay(original), display)
  const start = display.indexOf('नमस्ते')
  const end = start + 'नमस्ते'.length
  assert.equal(replaceEditorRange(original, start, end, '🧑🏽\r\nhello'), '🌙\r\n🧑🏽\r\nhello\rइंटर्नशिप')
  assert.equal(applyEditorChange(original, display.replace('नमस्ते', 'hello')), '🌙\r\nhello\rइंटर्नशिप')
  assert.equal(editorDisplay(replaceEditorRange('a\rb', 2, 2, '\n')), 'a\n\nb')
  assert.equal(editorDisplay(replaceEditorRange('a\rx\nb', 2, 3, '')), 'a\n\nb')
})

const draft = { company: '  Example  Labs ', position: 'Intern', sourceUrl: '', deadline: '', status: 'saved', notes: 'Private' }
const createdAt = '2026-04-03T12:00:00.000Z'
const later = '2026-04-04T12:00:00.000Z'

test('duplicate identity ignores case, spacing and compatibility equivalents, but distinguishes different positions', () => {
  assert.equal(applicationIdentity(draft), applicationIdentity({ company: 'ＥＸＡＭＰＬＥ labs', position: '  intern ' }))
  assert.notEqual(applicationIdentity(draft), applicationIdentity({ ...draft, position: 'Graduate' }))
})

test('application validation rejects malformed or unsafe source URLs and impossible deadlines', () => {
  for (const sourceUrl of ['not a URL', 'https:example.com', 'javascript:alert(1)', 'https://user:pass@example.com']) {
    assert.throws(() => normalizeApplication({ ...draft, sourceUrl }), /source URL/)
  }
  for (const deadline of ['2026-02-31', '2025-02-29', '04/03/2026', '0000-01-01']) {
    assert.throws(() => normalizeApplication({ ...draft, deadline }), /deadline/)
  }
  assert.throws(() => normalizeApplication({ ...draft, company: '   ' }), /company/)
  assert.throws(() => normalizeApplication({ ...draft, status: 'unknown' }), /stage/)
  assert.equal(normalizeApplication({ ...draft, deadline: '2028-02-29', sourceUrl: ' https://example.com/role ' }).sourceUrl, 'https://example.com/role')
})

test('stage transitions are recorded on create, edit and move, but metadata edits and no-op moves do not add history', () => {
  const added = { ...createApplication(normalizeApplication(draft), createdAt), id: 1 }
  const applied = changeApplicationStatus(added, 'applied', later)
  assert.strictEqual(changeApplicationStatus(applied, 'applied', later), applied)
  assert.deepEqual(editApplication(applied, { ...applied, notes: 'Updated' }, later).history, applied.history)
  const interviewing = editApplication(applied, { ...draft, status: 'interview' }, later)
  assert.deepEqual(interviewing.history, [
    { from: null, to: 'saved', at: createdAt },
    { from: 'saved', to: 'applied', at: later },
    { from: 'applied', to: 'interview', at: later },
  ])
  assert.equal(added.history.length, 1)
  assert.throws(() => changeApplicationStatus(added, 'unknown', later), /stage/)
})

test('dashboard counts only real records and excludes archived and closed applications from upcoming deadlines', () => {
  const base = createApplication(normalizeApplication(draft), createdAt)
  const applications = [
    { ...base, id: 1, deadline: '2026-04-03' },
    { ...base, id: 2, deadline: '2026-04-04', status: 'interview' },
    { ...base, id: 3, deadline: '2026-04-02' },
    { ...base, id: 4, deadline: '2026-04-04', archivedAt: later },
    { ...base, id: 5, deadline: '2026-04-05', status: 'withdrawn' },
    { ...base, id: 6, deadline: '2026-04-05', status: 'rejected' },
  ]
  const scans = [{ id: 1, scannedAt: createdAt, saved: true }, { id: 2, scannedAt: later, saved: false }]
  const today = localDateKey(new Date(2026, 3, 3, 23, 59))
  const summary = summarizeWorkspace({ applications, scans }, today)
  assert.deepEqual(summary.recent.map(({ id }) => id), [2, 1])
  assert.deepEqual(summary.saved.map(({ id }) => id), [1])
  assert.deepEqual(summary.deadlines.map(({ id }) => id), [1, 2])
  assert.equal(summary.activeCount, 5)
  assert.equal(summary.stages.find(({ status }) => status === 'saved').count, 2)
  assert.equal(summarizeWorkspace({ applications: [], scans: [] }, today).activeCount, 0)
})

test('JSON exports both record types, including original text, application notes and history', () => {
  const source = '🌙\r\nYou must pay a registration fee.'
  const scans = [{ id: 1, source, analysis: analyzePastedOpportunity(source), scannedAt: createdAt, saved: true }]
  const applications = [{ ...createApplication(normalizeApplication(draft), createdAt), id: 1 }]
  assert.deepEqual(JSON.parse(serializeWorkspaceExport({ scans, applications }, later)), { schemaVersion: 1, exportedAt: later, scans, applications })
})
