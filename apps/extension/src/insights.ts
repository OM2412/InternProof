import type { OpportunityAnalysis } from './analyzer-adapter.ts'

export interface SignalInsight {
  readonly id: 'payment-safety' | 'source-recognition' | 'listing-clarity' | 'pressure-check'
  readonly label: string
  readonly score: number
  readonly detail: string
}

const platforms: ReadonlyArray<readonly [string, string]> = [
  ['linkedin.com', 'LinkedIn'],
  ['amazon.jobs', 'Amazon Jobs'],
  ['internshala.com', 'Internshala'],
  ['unstop.com', 'Unstop'],
  ['naukri.com', 'Naukri'],
  ['indeed.com', 'Indeed'],
  ['greenhouse.io', 'Greenhouse'],
  ['lever.co', 'Lever'],
  ['workday.com', 'Workday'],
  ['wellfound.com', 'Wellfound'],
]

const rolePattern = /\b(?:internships?|job titles?|roles?|positions?|engineers?|developers?|analysts?|designers?|researchers?|product managers?|data scientists?)\b/iu
const skillsPattern = /\b(?:skills?|requirements?|qualifications?|experience|proficien(?:t|cy)|technologies|tech stack|responsibilities)\b/iu
const locationPattern = /\b(?:location|remote|hybrid|on[ -]site|work from|based in|city|relocation)\b/iu
const compensationPattern = /\b(?:salary|stipend|compensation|paid|per month|per annum|lpa|ctc)\b|(?:₹|\$|£|€)\s*\p{Nd}/iu
const urgencyPattern = /\b(?:urgent(?:ly)?|immediately|today|asap|within\s+\d+\s+(?:hours?|days?)|last chance)\b/iu
const offPlatformPattern = /\b(?:upi|whats?app|telegram|personal account|off[ -]platform|direct transfer)\b/iu
const paymentPattern = /\b(?:pay|payment|deposit|registration fee|joining fee|processing fee|application fee)\b|(?:₹|\$|£|€)\s*\p{Nd}/iu
const zeroAmountPattern = /(?:₹|\$|£|€|Rs\.?)\s*0+(?:\.0+)?/giu
const platformTrialPattern = /\b(?:premium|free trial|trial ends)\b/iu
const applicantFeePattern = /\b(?:registration|application|joining|onboarding|processing|placement|recruitment)\s+fees?\b|\b(?:applicant|candidate)\s+(?:must|should|needs? to)\s+pay\b/iu

function platformFor(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/\.$/u, '')
  for (const [domain, name] of platforms) {
    if (host === domain || host.endsWith(`.${domain}`)) return name
  }
  const labels = host.split('.')
  if (labels[0] === 'careers' && labels.length >= 3) return 'Careers domain'
  return null
}

function signalText(source: string): string {
  return source.replace(zeroAmountPattern, (amount, offset: number) => {
    const context = source.slice(Math.max(0, offset - 100), Math.min(source.length, offset + amount.length + 100))
    return platformTrialPattern.test(context) && !applicantFeePattern.test(context) ? ' ' : amount
  })
}

export function calculateInsights(source: string, kind: OpportunityAnalysis['kind'], hostname: string): SignalInsight[] {
  const platform = platformFor(hostname)
  const wording = signalText(source)
  const clarityChecks = [
    rolePattern.test(wording),
    skillsPattern.test(wording),
    locationPattern.test(wording),
    compensationPattern.test(wording),
  ]
  const clarityCount = clarityChecks.filter(Boolean).length
  const urgency = urgencyPattern.test(wording)
  const offPlatform = offPlatformPattern.test(wording)
  const payment = paymentPattern.test(wording) || kind === 'payment demand'
  const pressureScore = urgency && payment && offPlatform ? 15
    : (urgency && (payment || offPlatform)) || (payment && offPlatform) ? 35
      : urgency || offPlatform ? 65 : 100

  const paymentSafety = kind === 'no-fee statement' || kind === 'stipend offer' ? 100
    : kind === 'payment demand' ? 0
      : kind === 'paid course' ? 50 : 50

  return [
    {
      id: 'payment-safety',
      label: 'Payment Safety',
      score: paymentSafety,
      detail: kind === 'no-fee statement' ? 'A no-fee statement was found in the text.'
        : kind === 'stipend offer' ? 'A stipend offer was found in the text.'
          : kind === 'payment demand' ? 'An applicant payment demand was found in the text.'
            : 'The text does not establish a clear recruitment payment rule.',
    },
    {
      id: 'source-recognition',
      label: 'Recognized platform/domain',
      score: platform ? 100 : 0,
      detail: platform ? `${platform} domain recognized; this is not an endorsement or verification.`
        : 'No listed job-platform or careers domain was recognized.',
    },
    {
      id: 'listing-clarity',
      label: 'Listing Clarity',
      score: clarityCount * 25,
      detail: `${clarityCount} of 4 listing detail groups were detected.`,
    },
    {
      id: 'pressure-check',
      label: 'Pressure / Red-Flag Check',
      score: pressureScore,
      detail: pressureScore === 100
        ? 'No urgent off-platform payment wording was detected; this does not guarantee legitimacy.'
        : 'Pressure, payment, or off-platform wording was detected; review the exact text.',
    },
  ]
}
