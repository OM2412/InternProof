import { useState } from 'react'
import { sourceCategories, sourceLabels } from '../../../../contracts/v1/research.ts'
import type { PublicSource, SourceConflict } from '../../../../contracts/v1/research.ts'
import { referenceUrl } from '../../../../contracts/v1/research-validation.ts'
import { Badge, Card } from '../../shared/ui/feedback'

const interpretation = { reviewed_source: 'Manually reviewed source', allegation: 'Community allegation · not independently confirmed', unavailable: 'Source inaccessible · no fact established' }
const observation = (source: PublicSource) => source.claim === 'reference' ? 'Reference only' :
  `${source.claim === 'official_domain' ? 'Official domain recorded' : 'Recruiter domain recorded'}: ${source.domain}`

function SourceLink({ source }: { source: PublicSource }) {
  const url = referenceUrl(source.url)
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">Open source (new tab)</a> : <span>No public source URL</span>
}

export function EvidenceTimeline({ sources, conflicts }: { sources: PublicSource[]; conflicts: SourceConflict[] }) {
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState('all')
  const [sort, setSort] = useState('recent')
  const visible = sources.filter((source) => (category === 'all' || source.category === category) && (status === 'all' || source.interpretation === status))
    .sort((a,b) => (sort === 'recent' ? -1 : 1) * a.observedAt.localeCompare(b.observedAt) || a.id.localeCompare(b.id))
  return <div className="community-stack">
    {conflicts.map((item) => <Card className="community-stack" key={`${item.kind}:${item.sourceIds.join(':')}`}>
      <Badge tone="warning">{item.kind === 'official_sources_disagree' ? 'Reviewed sources disagree' : 'Observed recruiter domain differs'}</Badge>
      <p>{item.domains.join(' · ')}. A difference warrants independent verification; it does not establish fraud or company involvement.</p>
      <ul>{item.sourceIds.map((id) => <li key={id}>{sources.some((source) => source.id === id) ? <a href={`#source-${id}`}>View observation {id.slice(0, 8)}</a> : `Company observation ${id.slice(0, 8)} (on the referenced company profile)`}</li>)}</ul>
    </Card>)}
    <Card className="community-stack"><h2>Evidence timeline</h2>
      <p>Review status describes what an editor could observe. A registry or career page can support identity; an advisory is not an InternProof finding, and a reviewed community allegation is still an allegation.</p>
      <div className="community-actions">
        <label>Source category <select value={category} onChange={(event) => setCategory(event.currentTarget.value)}><option value="all">All categories</option>{sourceCategories.map((value) => <option key={value} value={value}>{sourceLabels[value]}</option>)}</select></label>
        <label>Interpretation <select value={status} onChange={(event) => setStatus(event.currentTarget.value)}><option value="all">All types</option>{Object.entries(interpretation).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Order <select value={sort} onChange={(event) => setSort(event.currentTarget.value)}><option value="recent">Newest observation first</option><option value="oldest">Oldest observation first</option></select></label>
      </div>
      <p role="status">{visible.length ? `${visible.length} observations` : 'No public observations match this view.'}</p>
      {!!visible.length && <><ol className="research-timeline">{visible.map((source) => <li id={`source-${source.id}`} key={source.id} tabIndex={-1} className="community-stack">
        <time dateTime={source.observedAt}>{source.observedAt.slice(0,10)} UTC</time><h3>{sourceLabels[source.category]}</h3>
        <Badge tone={source.interpretation === 'reviewed_source' ? 'neutral' : 'warning'}>{interpretation[source.interpretation]}</Badge>
        <p>{observation(source)}</p><p className="muted">{source.provenance === 'manual_url_review' ? 'Manual URL review' : 'Moderated intake · excerpt private'} · revision {source.version}</p><SourceLink source={source} />
      </li>)}</ol>
        <details><summary>Evidence as a table</summary><div className="research-table" tabIndex={0} role="region" aria-label="Evidence table">
          <table><caption>Observations in the current filter and order</caption><thead><tr><th scope="col">Observed</th><th scope="col">Source type</th><th scope="col">Interpretation</th><th scope="col">Observation</th><th scope="col">Reference</th></tr></thead>
            <tbody>{visible.map((source) => <tr key={source.id}><td>{source.observedAt.slice(0,10)}</td><th scope="row">{sourceLabels[source.category]}</th><td>{interpretation[source.interpretation]}</td><td>{observation(source)}</td><td><SourceLink source={source} /></td></tr>)}</tbody></table>
        </div></details></>}
    </Card>
  </div>
}
