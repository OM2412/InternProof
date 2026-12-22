import type { ActivityCounts, CampaignActivity } from '../../../../contracts/v1/reports.ts'
import './community.css'

export function Counts({ values }: { values: ActivityCounts }) {
  return <dl className="community-metrics"><div><dt>Eligible reports</dt><dd>{values.reports}</dd></div>
    <div><dt>Unique reporters</dt><dd>{values.uniqueReporters}</dd></div><div><dt>Evidence reviewed</dt><dd>{values.evidenceReviewed}</dd></div></dl>
}

export function attributionLabel(campaign: CampaignActivity) {
  return campaign.attribution === 'possible_impersonation' ? 'Possible impersonation · company involvement not established' : 'Campaign attribution unverified · not a company finding'
}
