import { createReportClient, ReportRequestError, reportProblem } from '../../contracts/v1/report-client.ts'
import type { ReportClient } from '../../contracts/v1/report-client.ts'
import { categories, categoryLabels, reportLabels } from '../../contracts/v1/reports.ts'
import type { ReportSubmission } from '../../contracts/v1/reports.ts'
import { reportDraft } from '../../contracts/v1/report-validation.ts'
import { element } from './view.ts'

const origin = 'http://localhost:8787'
export function installReporting(field: <T extends HTMLElement>(id: string) => T) {
  const tools = field<HTMLDetailsElement>('report-tools')
  const connect = field<HTMLFormElement>('report-connect')
  const session = field('report-session')
  const draft = field<HTMLFormElement>('report-draft')
  const confirm = field('report-confirm')
  const consent = field<HTMLInputElement>('report-consent')
  const send = field<HTMLButtonElement>('report-submit')
  const edit = field<HTMLButtonElement>('report-edit')
  const history = field<HTMLButtonElement>('report-history')
  const more = field<HTMLButtonElement>('report-more')
  const disconnect = field<HTMLButtonElement>('report-disconnect')
  const check = field<HTMLButtonElement>('report-check')
  const status = field('report-status')
  const list = field('report-list')
  let api: ReportClient | undefined
  let payload: ReportSubmission | undefined
  let next: string | null = null
  let busy = false
  for (const category of categories) if (category !== 'campaign_correction') {
    const option = element(document, 'option', categoryLabels[category]); option.value = category
    field('report-category').append(option)
  }

  function controls() {
    send.disabled = busy || !consent.checked || !payload
    edit.disabled = check.disabled = history.disabled = more.disabled = disconnect.disabled = busy
    more.hidden = !next
    for (const button of document.querySelectorAll<HTMLButtonElement>('#report-connect button, #report-draft button')) button.disabled = busy
  }
  function close() {
    api = undefined; payload = undefined; next = null; list.replaceChildren(); draft.reset()
    consent.checked = false; draft.hidden = false; confirm.hidden = true; connect.hidden = false; session.hidden = true
  }
  async function run(action: () => Promise<void>) {
    if (busy) return
    busy = true; status.textContent = 'Working…'; controls()
    try { await action() }
    catch (error) {
      if (error instanceof ReportRequestError && error.status === 401) close()
      status.textContent = reportProblem(error)
    } finally { busy = false; controls() }
  }
  function availability() {
    void run(async () => {
      const result = await createReportClient(origin).status()
      if (!result.enabled) {
        close(); connect.hidden = true
        status.textContent = 'Intake is disabled until OIDC and the migrated local database are ready.'
      } else {
        connect.hidden = !!api
        status.textContent = 'Private reporting is available. No information has been uploaded.'
      }
    })
  }
  tools.addEventListener('toggle', () => { if (tools.open && !api && !status.textContent) availability() })
  check.addEventListener('click', availability)
  connect.addEventListener('submit', (event) => {
    event.preventDefault()
    const token = String(new FormData(connect).get('token') ?? '').trim(); connect.reset()
    void run(async () => {
      const candidate = createReportClient(origin, token)
      if (!(await candidate.status()).enabled) throw new ReportRequestError(503)
      const account = await candidate.account(); api = candidate
      field('report-account').textContent = `Account: ${account.id}`
      connect.hidden = true; session.hidden = false; status.textContent = 'Connected. No report was sent.'
    })
  })
  draft.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!api || busy) return
    const form = new FormData(draft)
    const value = (name: string) => String(form.get(name) ?? '').trim()
    const report = reportDraft({ target: value('target'), label: value('label'), opportunityUrl: value('url') || null, category: value('category'),
      description: value('description'), evidence: value('evidence') || null, publicCampaignId: null })
    if (!report) { status.textContent = 'Check the listing URL and remove sensitive text or links from the description and evidence.'; return }
    payload = { operationId: crypto.randomUUID(), consent: true, report }
    field('report-preview').textContent = JSON.stringify(report, null, 2)
    consent.checked = false; draft.hidden = true; confirm.hidden = false; controls(); consent.focus()
    status.textContent = 'Review the exact fields above. Nothing has been sent.'
  })
  consent.addEventListener('change', controls)
  edit.addEventListener('click', () => { confirm.hidden = true; draft.hidden = false; payload = undefined; controls() })
  disconnect.addEventListener('click', () => { close(); status.textContent = 'Disconnected.'; controls() })
  send.addEventListener('click', () => {
    if (!api || !payload || !consent.checked) return
    const active = api; const reviewed = payload
    void run(async () => {
      const response = await active.submit(reviewed)
      payload = undefined; confirm.hidden = true; draft.reset(); draft.hidden = false
      status.textContent = `Report received (${reportLabels[response.state]}). Reference ${response.id}.`
    })
  })
  function load(append: boolean) {
    const active = api
    if (!active) return
    void run(async () => {
      const page = await active.history(append ? next ?? undefined : undefined)
      if (!append) list.replaceChildren()
      for (const report of page.items) list.append(element(document, 'li', `${report.label} — ${reportLabels[report.state]}`))
      next = page.next; status.textContent = page.items.length ? 'Private history loaded. Use the website for details or to request a correction or appeal.' : 'No private reports found.'
    })
  }
  history.addEventListener('click', () => load(false))
  more.addEventListener('click', () => load(true))
  controls()
}
