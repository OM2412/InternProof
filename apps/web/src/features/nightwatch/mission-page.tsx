import { Badge } from '../../shared/ui/feedback'
import { historicalShift as shift, nightwatchLinks, workflow } from './evidence'
import './mission.css'

export function MissionPage() {
  return <article className="mission">
    <header className="mission-hero">
      <div className="container">
        <p className="eyebrow">Engineering evidence / NightWatch</p>
        <h1>Mission Control<span>.</span></h1>
        <div className="mission-status" aria-label="Operation status">
          <Badge>Historical playback</Badge><Badge>Live status not connected</Badge>
        </div>
        <p>This read-only dashboard documents one past analyzer repair shift. It doesn’t report whether any operation is running now and cannot start, resume, publish or merge work.</p>
        <p className="mission-id">Shift <code>{shift.shiftId}</code></p>
      </div>
    </header>
    <div className="container mission-body">
      <section aria-labelledby="mission-observations">
        <p className="eyebrow">01 / Observations</p>
        <h2 id="mission-observations">The monitored window</h2>
        <dl className="mission-metrics">
          <div><dt>Scheduled elapsed duration</dt><dd>{shift.scheduledHours} hours</dd></div>
          <div><dt>Successful monitoring polls</dt><dd>{shift.polls.successful}</dd></div>
          <div><dt>Incomplete polls</dt><dd>{shift.polls.incomplete}</dd></div>
          <div><dt>Monitoring requests reserved</dt><dd>{shift.polls.requestsReserved}</dd></div>
          <div><dt>Actual repair attempts</dt><dd>{shift.repairs.attempts}</dd></div>
          <div><dt>Simulated worker starts</dt><dd>{shift.repairs.simulatedStarts}</dd></div>
        </dl>
        <p className="muted">The six hours describe the scheduled window, not uninterrupted activity. Reserved requests are not a count of requests actually sent.</p>
      </section>
      <section aria-labelledby="mission-handoffs">
        <p className="eyebrow">02 / Workflow</p>
        <h2 id="mission-handoffs">From observation to quality gate</h2>
        <p className="muted">This is the handoff order, not a timestamped event log.</p>
        <ol className="mission-workflow">
          {workflow.map(({ id, name, handoff }, index) => <li key={id}>
            <span className="mission-step" aria-hidden="true">0{index + 1}</span>
            <h3>{name}</h3><p>{handoff}</p>
          </li>)}
        </ol>
        <aside className="mission-recovery" aria-labelledby="mission-recovery">
          <Badge tone="success">Recovery observed</Badge>
          <h3 id="mission-recovery">The shift resumed after shutdown</h3>
          <p>Persistent state was resumed after an unexpected laptop shutdown. On resume, the workflow checks saved checkpoints and verified receipts; ambiguous work needs human reconciliation rather than an automatic retry.</p>
        </aside>
      </section>
      <section aria-labelledby="mission-results">
        <p className="eyebrow">03 / Outcomes</p>
        <h2 id="mission-results">Published candidates, checked evidence</h2>
        <div className="mission-outcomes">
          <div>
            <h3>Autonomous repair PRs</h3>
            <ul className="mission-prs" aria-label="Autonomous repair pull requests">
              {shift.repairs.pullRequests.map((number) => <li key={number}><a href={nightwatchLinks.pullRequest(number)}>PR #{number}</a></li>)}
            </ul>
            <p><strong>{shift.repairs.individualChecksPassed} individual CI and SonarQube checks passed.</strong> This is a count of checks, not merges.</p>
          </div>
          <div>
            <h3><a href={nightwatchLinks.pullRequest(shift.integrated.pullRequest)}>Integrated PR #{shift.integrated.pullRequest}</a></h3>
            <p><strong>{shift.integrated.localRegressionTestsPassed} analyzer regression tests passed locally.</strong> The integrated CI and SonarQube workflow also passed.</p>
          </div>
        </div>
        <p className="muted">Passing gates are not merge approval. This snapshot does not publish costs or private repair output. See <a href={nightwatchLinks.actions}>repository CI workflows</a> for public GitHub evidence.</p>
      </section>
    </div>
  </article>
}
