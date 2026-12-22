export type ResumeCategoryId = 'core-skills' | 'tools-stack' | 'role-project'

export interface ResumeCategoryMatch {
  readonly id: ResumeCategoryId
  readonly label: string
  readonly matched: string[]
  readonly missing: string[]
  readonly score: number
}

export interface ResumeMatch {
  readonly score: number
  readonly matchedSkills: string[]
  readonly missingSkills: string[]
  readonly categories: ResumeCategoryMatch[]
  readonly suggestions: string[]
}

interface Keyword {
  readonly label: string
  readonly aliases?: readonly string[]
}

interface KeywordGroup {
  readonly id: ResumeCategoryId
  readonly label: string
  readonly keywords: readonly Keyword[]
}

const keywordGroups: readonly KeywordGroup[] = [
  {
    id: 'core-skills',
    label: 'Core Skills',
    keywords: [
      { label: 'Communication', aliases: ['written communication', 'verbal communication'] },
      { label: 'Problem solving', aliases: ['problem-solving'] },
      { label: 'Data analysis', aliases: ['data analytics'] },
      { label: 'Teamwork', aliases: ['collaboration'] },
      { label: 'Research', aliases: ['user research'] },
      { label: 'Project management' },
      { label: 'Testing', aliases: ['quality assurance', 'qa testing'] },
      { label: 'Debugging' },
      { label: 'Design', aliases: ['user experience', 'ui/ux'] },
      { label: 'Marketing' },
      { label: 'Customer service', aliases: ['customer support'] },
      { label: 'Writing', aliases: ['technical writing'] },
    ],
  },
  {
    id: 'tools-stack',
    label: 'Tools & Stack',
    keywords: [
      { label: 'JavaScript', aliases: ['js'] },
      { label: 'TypeScript', aliases: ['ts'] },
      { label: 'Python' },
      { label: 'Java' },
      { label: 'C++' },
      { label: 'C#' },
      { label: 'React' },
      { label: 'Node.js', aliases: ['node'] },
      { label: 'SQL' },
      { label: 'PostgreSQL', aliases: ['postgres'] },
      { label: 'MongoDB' },
      { label: 'Git' },
      { label: 'Docker' },
      { label: 'AWS', aliases: ['amazon web services'] },
      { label: 'Azure' },
      { label: 'Google Cloud', aliases: ['gcp'] },
      { label: 'HTML' },
      { label: 'CSS' },
      { label: 'Excel', aliases: ['microsoft excel'] },
      { label: 'Figma' },
      { label: 'Power BI' },
      { label: 'Tableau' },
      { label: 'Pandas' },
      { label: 'TensorFlow' },
      { label: 'PyTorch' },
      { label: 'FastAPI' },
      { label: 'Spring Boot' },
    ],
  },
  {
    id: 'role-project',
    label: 'Role & Project Keywords',
    keywords: [
      { label: 'Internship', aliases: ['intern'] },
      { label: 'Frontend development', aliases: ['frontend', 'front-end'] },
      { label: 'Backend development', aliases: ['backend', 'back-end'] },
      { label: 'Full-stack development', aliases: ['full stack', 'fullstack'] },
      { label: 'Software engineering', aliases: ['software engineer', 'software developer'] },
      { label: 'Data analyst', aliases: ['data scientist', 'analytics'] },
      { label: 'Product management', aliases: ['product manager'] },
      { label: 'Machine learning', aliases: ['ml'] },
      { label: 'Cloud computing' },
      { label: 'API development', aliases: ['apis', 'rest api'] },
      { label: 'CI/CD', aliases: ['continuous integration', 'continuous deployment'] },
      { label: 'Automation' },
    ],
  },
]

const maximumResumeCharacters = 30_000
const maximumResumeFileBytes = 8_000_000

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

function matchesTerm(source: string, term: string): boolean {
  const expression = escapeRegExp(term).replace(/\s+/gu, '[\\s-]+')
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${expression}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(source)
}

function hasKeyword(source: string, keyword: Keyword): boolean {
  return [keyword.label, ...(keyword.aliases ?? [])].some((term) => matchesTerm(source, term))
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)]
}

export function analyzeResumeMatch(listing: string, resume: string): ResumeMatch {
  const normalizedListing = listing.normalize('NFKC')
  const normalizedResume = resume.normalize('NFKC')
  const categories = keywordGroups.map((group): ResumeCategoryMatch => {
    const listingKeywords = group.keywords.filter((keyword) => hasKeyword(normalizedListing, keyword))
    const matched = listingKeywords.filter((keyword) => hasKeyword(normalizedResume, keyword)).map(({ label }) => label)
    const missing = listingKeywords.filter((keyword) => !hasKeyword(normalizedResume, keyword)).map(({ label }) => label)
    const total = listingKeywords.length
    return { id: group.id, label: group.label, matched, missing, score: total ? Math.round(matched.length / total * 100) : 0 }
  })

  const matchedSkills = unique(categories.flatMap(({ matched }) => matched))
  const missingSkills = unique(categories.flatMap(({ missing }) => missing))
  const total = matchedSkills.length + missingSkills.length
  const suggestions = makeSuggestions(missingSkills)

  return {
    score: total ? Math.round(matchedSkills.length / total * 100) : 0,
    matchedSkills,
    missingSkills,
    categories,
    suggestions,
  }
}

function makeSuggestions(missingSkills: readonly string[]): string[] {
  const suggestions = missingSkills.slice(0, 5).map((skill) => `If accurate, add a project or experience bullet showing how you used ${skill}.`)
  if (suggestions.length < 3) {
    suggestions.push('Tailor your summary to the opportunity’s role and the relevant experience you can support with examples.')
  }
  if (suggestions.length < 4) {
    suggestions.push('Add measurable outcomes to relevant projects, such as users reached, time saved, or tests added.')
  }
  if (suggestions.length < 5) {
    suggestions.push('Keep the skills section specific and prioritize tools or methods that you have actually used.')
  }
  return suggestions.slice(0, 5)
}

function latin1(bytes: Uint8Array): string {
  return new TextDecoder('windows-1252').decode(bytes)
}

function decodePdfLiteral(value: string): string {
  let decoded = ''
  for (let index = 0; index < value.length; index++) {
    const character = value[index]!
    if (character !== '\\') {
      decoded += character
      continue
    }
    const escaped = value[++index]
    if (escaped === undefined) break
    if (escaped === '\r' || escaped === '\n') {
      if (escaped === '\r' && value[index + 1] === '\n') index++
      continue
    }
    const controls: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }
    if (escaped in controls) decoded += controls[escaped]
    else if (/[0-7]/u.test(escaped)) {
      let octal = escaped
      while (octal.length < 3 && /[0-7]/u.test(value[index + 1] ?? '')) octal += value[++index]
      decoded += String.fromCharCode(Number.parseInt(octal, 8))
    } else decoded += escaped
  }
  return decoded
}

function parsePdfString(stream: string, start: number): { text: string; end: number } | null {
  if (stream[start] === '(') {
    let depth = 1
    let raw = ''
    for (let index = start + 1; index < stream.length; index++) {
      const character = stream[index]!
      if (character === '\\') {
        raw += character + (stream[index + 1] ?? '')
        index++
      } else if (character === '(') {
        depth++
        raw += character
      } else if (character === ')') {
        depth--
        if (depth === 0) return { text: decodePdfLiteral(raw), end: index + 1 }
        raw += character
      } else raw += character
    }
    return null
  }
  if (stream[start] !== '<' || stream[start + 1] === '<') return null
  const end = stream.indexOf('>', start + 1)
  if (end < 0) return null
  const hex = stream.slice(start + 1, end).replace(/\s/gu, '')
  if (!/^(?:[a-f\d]{2})*$/iu.test(hex)) return null
  const bytes = Uint8Array.from(hex.match(/.{2}/gu) ?? [], (byte) => Number.parseInt(byte, 16))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), end: end + 1 }
  }
  return { text: latin1(bytes), end: end + 1 }
}

function skipWhitespace(source: string, start: number): number {
  let index = start
  while (/\s/u.test(source[index] ?? '')) index++
  return index
}

function extractTextOperators(stream: string): string {
  const chunks: string[] = []
  for (let index = 0; index < stream.length; index++) {
    if (stream[index] === '[') {
      let cursor = index + 1
      const values: string[] = []
      while (cursor < stream.length && stream[cursor] !== ']') {
        const token = parsePdfString(stream, cursor)
        if (token) {
          values.push(token.text)
          cursor = token.end
        } else cursor++
      }
      if (stream[cursor] === ']') {
        const operator = skipWhitespace(stream, cursor + 1)
        if (stream.startsWith('TJ', operator) && !/[A-Za-z]/u.test(stream[operator + 2] ?? '')) {
          chunks.push(values.join(''))
          index = operator + 1
        }
      }
    } else {
      const token = parsePdfString(stream, index)
      if (!token) continue
      const operator = skipWhitespace(stream, token.end)
      if (stream.startsWith('Tj', operator) && !/[A-Za-z]/u.test(stream[operator + 2] ?? '')) {
        chunks.push(token.text)
        index = operator + 1
      }
    }
  }
  return chunks.join(' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/gu, ' ').replace(/\s+/gu, ' ').trim()
}

async function inflatePdfStream(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function extractPdfText(bytes: ArrayBuffer): Promise<string> {
  if (bytes.byteLength > maximumResumeFileBytes) throw new Error('PDF exceeds the 8 MB local reading limit')
  const sourceBytes = new Uint8Array(bytes)
  const source = latin1(sourceBytes)
  const chunks: string[] = []
  let cursor = 0

  while (cursor < source.length) {
    const streamIndex = source.indexOf('stream', cursor)
    if (streamIndex < 0) break
    let dataStart = streamIndex + 'stream'.length
    if (source[dataStart] === '\r' && source[dataStart + 1] === '\n') dataStart += 2
    else if (source[dataStart] === '\n' || source[dataStart] === '\r') dataStart++
    const headerStart = Math.max(source.lastIndexOf('obj', streamIndex), 0)
    const header = source.slice(headerStart, streamIndex)
    const declaredLength = /\/Length\s+(\d+)\b/u.exec(header)?.[1]
    const end = declaredLength ? dataStart + Number(declaredLength) : source.indexOf('endstream', dataStart)
    const endstreamIndex = source.indexOf('endstream', end)
    if (end < dataStart || endstreamIndex < 0) break
    const flate = /\/Filter\s*(?:\[\s*)?\/FlateDecode\b/u.test(header)
    if (/\/Subtype\s*\/Image\b/u.test(header)) {
      cursor = endstreamIndex + 'endstream'.length
      continue
    }
    const streamBytes = sourceBytes.subarray(dataStart, end)
    try {
      const decoded = flate ? await inflatePdfStream(streamBytes) : streamBytes
      const content = extractTextOperators(latin1(decoded))
      if (content) chunks.push(content)
    } catch {
      throw new Error('A compressed PDF stream could not be decoded. Paste selectable text from the PDF instead.')
    }
    cursor = endstreamIndex + 'endstream'.length
  }

  const text = chunks.join('\n')
  if (text.length > maximumResumeCharacters) throw new Error('PDF text exceeds the 30,000 character local limit')
  return text
}

export async function readResumeFile(file: File): Promise<string> {
  if (file.size > maximumResumeFileBytes) throw new Error('Choose a resume file smaller than 8 MB')
  const extension = file.name.toLowerCase().split('.').pop()
  let text: string
  if (extension === 'txt' || extension === 'md') text = await file.text()
  else if (extension === 'pdf') text = await extractPdfText(await file.arrayBuffer())
  else throw new Error('Choose a .txt, .md, or text-based .pdf file')
  if (!text.trim()) throw new Error('No readable text found. For scanned PDFs, paste selectable text into the box instead.')
  if (text.length > maximumResumeCharacters) throw new Error('Resume text exceeds the 30,000 character local limit')
  return text
}
