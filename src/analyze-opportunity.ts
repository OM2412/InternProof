export interface EvidenceSpan {
  readonly text: string;
  /** Inclusive UTF-16 offset in the supplied text. */
  readonly start: number;
  /** Exclusive UTF-16 offset in the supplied text. */
  readonly end: number;
}

export type FindingKind = 'payment demand' | 'no-fee statement' | 'stipend offer' | 'paid course';

export type OpportunityAnalysis =
  | { readonly kind: FindingKind; readonly evidence: EvidenceSpan; readonly explanation: string }
  | { readonly kind: 'insufficient evidence'; readonly evidence: EvidenceSpan | null; readonly explanation: string };

const applicant = String.raw`(?:you|(?:all\s+)?(?:applicants|candidates|interns))`;
const employerRole = String.raw`(?:company|employer|recruiter)`;
const employer = String.raw`(?:we|the\s+${employerRole})`;
const number = String.raw`\p{Nd}+(?:,\p{Nd}+)*(?:\.\p{Nd}+)?`;
const money = String.raw`(?:(?:₹|\$|£|€|(?:INR|USD|Rs\.?)\s*)\s*${number}|${number}\s*(?:INR|USD|rupees|रुपये))`;
const price = String.raw`(?:${money}|${number})`;
const feeModifier = String.raw`(?:(?:non[ -]?)?refundable|nominal|one[ -]?time|small|initial|minimal)`;
const namedFee = String.raw`(?:(?:registration|joining|onboarding|application|processing|placement|recruitment|interview|security|training|internship)[ -]+(?:fees?|charges?|deposits?)|(?:रजिस्ट्रेशन|पंजीकरण|जॉइनिंग|आवेदन)\s+(?:फीस|शुल्क))`;
const fee = String.raw`(?:(?:${feeModifier}\s+){0,2}${namedFee}|(?:${feeModifier}\s+){0,2}fees?)`;
const feeAmount = String.raw`(?:\s*(?:of\s+|:\s*|–\s*|-\s*|\s+)${price})?`;
const feeArticle = String.raw`(?:(?:a|an|the|any)\s+)?`;
const feeRequirement = String.raw`(?:mandatory|required|compulsory)`;
const pricedFee = String.raw`${feeArticle}${fee}${feeAmount}`;
const stipend = String.raw`(?:a\s+)?(?:(?:monthly|weekly)\s+)?(?:stipend(?:\s+of\s+${price})?|${money}\s+(?:per\s+(?:month|week)\s+)?(?:as\s+(?:a\s+)?)?stipend)`;
const obligation = String.raw`(?:must|should|need(?:s)?\s+to|ha(?:ve|s)\s+to|(?:are|is)\s+required\s+to|will\s+need\s+to)`;
const leftEdge = String.raw`(?<![\p{L}\p{M}\p{N}_])`;
const rightEdge = String.raw`(?![\p{L}\p{M}\p{N}_])`;

function signal(body: string): RegExp {
  return new RegExp(`${leftEdge}(?:${body})${rightEdge}`, 'giu');
}

const noFeeRules = [
  signal(String.raw`(?:${employer}\s+)?(?:never|do(?:es)?\s+not|don['’]t|doesn['’]t|will\s+not|won['’]t)\s+charge\s+(?:${applicant}\s+)?${pricedFee}`),
  // In a fee-refund denial, no modifies the refund, not the fee.
  signal(String.raw`(?:there\s+(?:is|are)\s+)?no\s+(?:${fee}|payment)(?![\s-]+refunds?${rightEdge})${feeAmount}(?:\s+(?:(?:is|are)\s+)?(?:charged|required|due))?`),
  signal(String.raw`(?:${applicant}\s+)?(?:(?:do\s+not|don['’]t)\s+(?:have|need)|(?:are|is)\s+not\s+required)\s+to\s+pay\s+${pricedFee}`),
  signal(String.raw`${pricedFee}\s+(?:is|are)\s+(?:not\s+(?:charged|required|due)|waived)`),
];

const stipendRules = [
  signal(String.raw`${employer}\s+(?:will\s+)?(?:pays?|offers?|provides?)\s+(?:${applicant}\s+)?${stipend}`),
  signal(String.raw`${applicant}\s+(?:will\s+)?(?:receive|get|(?:are|will\s+be)\s+paid)\s+${stipend}`),
  signal(String.raw`(?:(?:monthly|weekly)\s+)?stipend\s*(?::|–|-)\s*${money}`),
];

const courseRules = [
  signal(String.raw`(?:an?\s+)?(?:(?:optional|self-paced)\s+)?paid\s+(?:(?:online|training)\s+)?(?:courses?|workshops?)(?:\s+(?:costing|priced\s+at)\s+${price})?`),
  signal(String.raw`(?:courses?|workshops?)\s+(?:costs?|(?:is\s+)?priced\s+at|fees?\s*(?::|of|–|-))\s*${price}`),
];

const paymentVerbs = String.raw`(?:pay|submit|deposit|send|transfer)`;
const paymentWarningRules = [
  signal(String.raw`(?:never|do\s+not|don['’]t)\s+${paymentVerbs}\s+${feeArticle}(?:${feeRequirement}\s+)?${fee}${feeAmount}`),
];
const directive = signal(String.raw`(?:(?:(?<payer>${applicant})\s+)?${obligation}\s+|(?<polite>please)\s+)?${paymentVerbs}\s+(?:${pricedFee}|${money}(?:\s+(?:as|for)\s+${pricedFee})?|${number}(?=\s+to\s+(?:apply|join|register)\b))`);
const demandRules = [
  directive,
  signal(String.raw`${pricedFee}\s*(?:\(\s*)?(?:(?:is|are|will\s+be)\s+)?(?:required|mandatory|compulsory|due|payable)(?:\s*\))?`),
  signal(String.raw`${feeRequirement}\s+${pricedFee}`),
  signal(String.raw`${employer}\s+(?:will\s+)?charges?\s+(?:${applicant}\s+)?${pricedFee}`),
  signal(String.raw`(?:${price}\s+${namedFee}|${namedFee}${feeAmount})\s+(?:(?:den[ai]|bharn[ai]|(?:pay|jama)\s+karn[ai])\s+h(?:ai|og[ai])|(?:देनी|देना|भरनी|भरना|जमा\s+करना)\s+(?:है|होगी|होगा))`),
];

const employerFee = String.raw`${feeArticle}(?:${feeRequirement}\s+)?${fee}${feeAmount}`;
const employerPaidFeeRules = [
  signal(String.raw`${employer}\s+(?:(?:will|${obligation})\s+)?(?:covers?|covered|pays?|paid|funds?|funded)\s+${employerFee}`),
  signal(String.raw`${employerFee}\s+(?:(?:is|are|was|were|will\s+be|must\s+be)\s+)?(?:payable|paid|covered|funded)\s+by\s+(?:us|(?:the\s+)?${employerRole})`),
];

const namedFeeInText = new RegExp(namedFee, 'iu');
const recruitmentContext = /\b(?:internships?|jobs?|hiring|recruitment|interviews?|applicants?|candidates?|placement|(?:to|before\s+you)\s+apply)\b|इंटर्नशिप|नौकरी|भर्ती/iu;
const deniedRole = /\b(?:not\s+(?:an?\s+)?|no\s+)(?:internships?|jobs?)\b/giu;
const courseContext = /\b(?:courses?|workshops?|enrol(?:l)?(?:ment)?)\b/iu;
const unrelatedFeePurpose = /^\s+for\s+(?:(?:a|an|the|this|that|our)\s+)?(?:sports?|chess)\s+(?:competitions?|tournaments?)\b/iu;
const unrelatedEventContext = /\b(?:sports?|chess)\s+(?:competitions?|tournaments?)\b/iu;
// Carry recruitment context into the next clause only after an explicit selection
// notice tied to an employment opportunity. A generic mention of internships in
// an event description is not enough to qualify a later payment request.
const recruitmentSelectionContext = /\b(?:shortlisted|selected|chosen|accepted)\b[^.!?]{0,100}\b(?:for\s+(?:(?:the|a|an|our|this)\s+)?(?:[\p{L}\p{N}/-]+\s+){0,4}(?:internships?|jobs?|roles?|positions?)|as\s+(?:an?\s+)?(?:[\p{L}\p{N}/-]+\s+){0,3}(?:intern|trainee))\b|\b(?:internships?|jobs?|roles?|positions?)\b[^.!?]{0,100}\b(?:shortlisted|selected|chosen|accepted)\b/iu;
const recruitmentPaymentPurpose = /^\s+to\s+(?:confirm\s+(?:your|the)\s+(?:seat|position|slot|internship)|receive\s+(?:an|your|the)\s+offer\s+letter)\s*$/iu;
const recruitmentLeadIn = /^(?:to\s+(?:apply|join|register|(?:confirm|secure|reserve|lock|complete|finalize)\s+(?:your|the|this)\s+(?:position|seat|slot|offer|internship|role|application|onboarding|joining|selection))|for\s+(?:this|the|our)\s+(?:internship|job|role|position|offer))\b.*[,:]$/iu;
const amountRule = signal(money);

interface Clause {
  text: string;
  start: number;
  question: boolean;
}

function* clausesOf(text: string): Iterable<Clause> {
  const boundaries = /(?<!\bRs)\.(?=\s|$)|[!?;।\r\n]|\b(?:but|however|whereas)\b/giu;
  let start = 0;
  for (const boundary of text.matchAll(boundaries)) {
    yield { text: text.slice(start, boundary.index), start, question: boundary[0] === '?' };
    start = boundary.index + boundary[0].length;
  }
  yield { text: text.slice(start), start, question: false };
}

function spanOf(clause: Clause, match: RegExpExecArray): EvidenceSpan {
  const start = clause.start + match.index;
  return { text: match[0], start, end: start + match[0].length };
}

function* matchesIn(clause: Clause, rules: readonly RegExp[]): Generator<RegExpExecArray, void> {
  if (clause.question) return;
  for (const rule of rules) {
    for (const match of clause.text.matchAll(rule)) {
      const prefix = clause.text.slice(0, match.index);
      // A condition about a possible fee is not itself a fee. A condition
      // separated from the instruction ("If selected, you must pay…") can be.
      if (/\b(?:if|whether)\b[^,:]*$/iu.test(prefix)) continue;
      yield match;
    }
  }
}

const explanations: Record<FindingKind, string> = {
  'payment demand': 'The text explicitly asks for payment from the applicant in a recruitment context.',
  'no-fee statement': 'The text explicitly states that a fee is not charged or required.',
  'stipend offer': 'The text describes a stipend paid to the applicant or intern, not a fee paid by them.',
  'paid course': 'The text advertises a paid course or workshop without an explicit recruitment payment demand.',
};

/** Analyze only the supplied text; no I/O, company judgments, or risk scores. */
export function analyzeOpportunity(text: string): OpportunityAnalysis {
  const findings: Partial<Record<FindingKind, EvidenceSpan>> = {};
  let amount: EvidenceSpan | null = null;
  let previousSelectionNotice = false;

  for (const clause of clausesOf(text)) {
    // Keep the previous non-empty clause across CR/LF boundaries produced by CRLF.
    if (!clause.text.trim()) continue;
    const followsSelectionNotice = previousSelectionNotice;
    const noFees = Array.from(matchesIn(clause, noFeeRules), (match) => spanOf(clause, match));
    const stipendOffer = matchesIn(clause, stipendRules).next().value;
    const paidCourse = matchesIn(clause, courseRules).next().value;
    const recruitment = recruitmentContext.test(clause.text.replace(deniedRole, ' '));
    const selectionText = clause.text.replace(deniedRole, ' ');
    previousSelectionNotice = !clause.question
      && !/\b(?:not|never|isn't|aren't|wasn't|weren't|haven't|hasn't)\b[^.!?]{0,20}\b(?:shortlisted|selected|chosen|accepted)\b/iu.test(selectionText)
      && recruitmentSelectionContext.test(selectionText);
    const course = courseContext.test(clause.text);
    if (noFees[0]) findings['no-fee statement'] ??= noFees[0];
    if (stipendOffer) findings['stipend offer'] ??= spanOf(clause, stipendOffer);
    if (paidCourse) findings['paid course'] ??= spanOf(clause, paidCourse);

    // Payer attribution only excludes demands about that fee, not other charges in the clause.
    const excludedDemandSpans = [
      ...noFees,
      ...Array.from(matchesIn(clause, paymentWarningRules), (match) => spanOf(clause, match)),
      ...Array.from(matchesIn(clause, employerPaidFeeRules), (match) => spanOf(clause, match)),
    ];
    for (const match of matchesIn(clause, demandRules)) {
      const evidence = spanOf(clause, match);
      if (excludedDemandSpans.some((excluded) => evidence.start < excluded.end && evidence.end > excluded.start)) continue;
      if (unrelatedFeePurpose.test(clause.text.slice(match.index + match[0].length)) || (!recruitment && unrelatedEventContext.test(clause.text))) continue;
      const prefix = clause.text.slice(0, match.index).trim();
      if (/\b(?:no|not|optional|waived)\s*$/iu.test(prefix)) continue;
      if (match.groups && !match.groups.payer && !match.groups.polite && prefix && !recruitmentLeadIn.test(prefix)) continue;
      if (!recruitment && (!namedFeeInText.test(evidence.text) || course)) {
        // A bare amount is recruitment-related only when a specific selection
        // notice immediately precedes it and its stated purpose is offer/seat
        // confirmation. Do not inherit context from a generic event mention.
        const purpose = clause.text.slice(match.index + match[0].length);
        if (!followsSelectionNotice || course || !match.groups || !recruitmentPaymentPurpose.test(purpose)) continue;
      }
      findings['payment demand'] ??= evidence;
    }

    const mentionedAmount = clause.text.matchAll(amountRule).next().value;
    if (mentionedAmount) amount ??= spanOf(clause, mentionedAmount);
  }

  for (const kind of ['payment demand', 'no-fee statement', 'paid course', 'stipend offer'] as const) {
    const evidence = findings[kind];
    if (evidence) return { kind, evidence, explanation: explanations[kind] };
  }

  return {
    kind: 'insufficient evidence',
    evidence: amount,
    explanation: amount
      ? 'The text gives an amount but does not establish who pays it or what it is for.'
      : 'The text does not contain an explicit payment demand, no-fee statement, stipend offer, or paid course.',
  };
}