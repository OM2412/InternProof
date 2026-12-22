import { useId, useState } from 'react'
import { routes } from '../../app/routes'
import { Button, ButtonLink } from '../../shared/ui/controls'
import { Badge } from '../../shared/ui/feedback'
import { Icon } from '../../shared/ui/icon'
import { attributionLabel, Counts } from '../community/activity-summary'
import { feedLabels } from '../community/live-intelligence'
import type { Feed } from '../community/live-intelligence'
import { RecruitmentWatch, ReportingPreview } from './overview-previews'

export function LiveWatch({ feed }: { feed: Feed }) {
  const [index, setIndex] = useState(0)
  const target = useId()
  const campaigns = feed.snapshot?.campaigns ?? []
  const effective = campaigns.length ? index % campaigns.length : 0
  const item = campaigns[effective]
  return <div className="community-stack">
    <p className="muted" role="status">{feedLabels[feed.state]}</p>
    {!feed.snapshot ? <RecruitmentWatch /> : !item ? <div className="preview-frame community-live-card">No reviewed campaigns are eligible for this period.</div> :
      <div className="preview-frame watch-preview" role="group" aria-roledescription="carousel" aria-label="Reviewed recruitment campaign activity">
        <div className="preview-bar"><span><Icon name="layers" size={17} /> Evidence desk</span><Badge>Public aggregates</Badge></div>
        <div id={target} className="watch-preview__current" aria-live="polite">
          <div key={item.id} className="watch-slide scene-in" role="group" aria-roledescription="slide" aria-label={`${effective + 1} of ${campaigns.length}`}>
            <div className="watch-slide__case"><p className="preview-kicker">Campaign {effective + 1}</p><h3>{item.label}</h3><p>{attributionLabel(item)}</p></div>
            <div className="watch-slide__evidence"><Counts values={item} /><ButtonLink variant="secondary" to={`${routes.intelligence.path}?campaign=${item.id}`}>Campaign detail</ButtonLink></div>
          </div>
        </div>
        <div className="watch-preview__controls"><span className="preview-kicker">{effective + 1} / {campaigns.length}</span><div className="preview-actions">
          <Button variant="secondary" aria-controls={target} disabled={campaigns.length < 2} onClick={() => setIndex((effective - 1 + campaigns.length) % campaigns.length)}>Previous</Button>
          <Button variant="secondary" aria-controls={target} disabled={campaigns.length < 2} onClick={() => setIndex((effective + 1) % campaigns.length)}>Next</Button>
        </div></div>
      </div>}
    <ButtonLink variant="secondary" to={routes.intelligence.path}>Explore recruitment intelligence</ButtonLink>
  </div>
}

export function LiveReporting({ feed }: { feed: Feed }) {
  return <div className="community-stack">
    <p className="muted" role="status">{feedLabels[feed.state]}</p>
    {feed.snapshot ? <div className="preview-frame community-live-card community-stack"><Counts values={feed.snapshot.totals} />
      <p>{feed.snapshot.totals.reports ? 'Only eligible moderated reports are counted. Review is not an official finding.' : 'No eligible reports in this period.'}</p>
    </div> : <ReportingPreview />}
    <ButtonLink to={routes.reports.path} variant="secondary">Open private community reporting</ButtonLink>
  </div>
}
