import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import ts from 'typescript'
import { createElement } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { matchRoutes, MemoryRouter } from 'react-router'
import { optionalApiProblem, optionalApiWakeMessage } from '../src/app/connection.ts'
import { routes } from '../src/app/routes.ts'
import { historicalShift, nightwatchLinks, workflow } from '../src/features/nightwatch/evidence.ts'
import { scannerSamples } from '../src/features/workspace/scanner-samples.ts'
import { analyzePastedOpportunity } from '../src/features/workspace/analyzer-adapter.ts'

// Use the existing compiler for SSR checks without Vite, browser permissions or API configuration.
const sourceRoot = new URL('../src/', import.meta.url).href
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(sourceRoot) && specifier.startsWith('.')) {
      const url = new URL(specifier, context.parentURL)
      for (const extension of ['.ts', '.tsx']) {
        const candidate = new URL(url.href + extension)
        if (existsSync(candidate)) return next(candidate.href, context)
      }
    }
    return next(specifier, context)
  },
  load(uri, context, next) {
    if (!uri.startsWith(sourceRoot)) return next(uri, context)
    if (uri.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true }
    if (!/\.tsx?$/u.test(uri)) return next(uri, context)
    const source = readFileSync(new URL(uri), 'utf8').replaceAll('import.meta.env', '({ BASE_URL: "/", PROD: true, DEV: false })')
    const { outputText } = ts.transpileModule(source, { fileName: uri, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX } })
    return { format: 'module', source: outputText, shortCircuit: true }
  },
})
const { App, appRoutes } = await import('../src/app/app.tsx')

async function render(path) {
  const stream = await renderToReadableStream(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)), { onError(error) { throw error } })
  await stream.allReady
  return new Response(stream).text()
}

test.after(() => hooks.deregister())

test('Mission Control renders only the historical snapshot and fixed public PR evidence', async () => {
  assert.deepEqual(historicalShift, {
    mode: 'historical', liveStatus: 'not-connected', shiftId: 'dbb253c5-421d-4d9f-9318-c2ed3e7512a8', scheduledHours: 6,
    polls: { successful: 9, incomplete: 2, requestsReserved: 135 },
    repairs: { attempts: 4, simulatedStarts: 0, pullRequests: [9, 10, 11, 12], individualChecksPassed: 8 },
    recovery: 'resumed-persistent-state-after-shutdown', integrated: { pullRequest: 13, localRegressionTestsPassed: 31, workflow: 'passed' },
  })
  const html = (await render('/nightwatch?log=INJECTED_PRIVATE_OUTPUT')).replaceAll('<!-- -->', '')
  assert.match(html, /Historical playback.*Live status not connected/u)
  assert.match(html, /scheduled window, not uninterrupted activity/u)
  assert.match(html, /Persistent state was resumed after an unexpected laptop shutdown/u)
  assert.match(html, /31 analyzer regression tests passed locally/u)
  assert.match(html, /8 individual CI and SonarQube checks passed/u)
  for (const { name } of workflow) assert.ok(html.includes(`<h3>${name}</h3>`), name)
  assert.deepEqual([...html.matchAll(/href="(https:\/\/github\.com\/[^"]+)"/gu)].map((match) => match[1]), [9, 10, 11, 12, 13].map(nightwatchLinks.pullRequest).concat(nightwatchLinks.actions, 'https://github.com/OM2412/InternProof'))
  assert.doesNotMatch(html, /INJECTED_PRIVATE_OUTPUT|\.runtime|file:\/\/|<form\b/u)
})

test('all published paths match actual routes; homepage links, unavailable state and clean extension handoff render', async () => {
  for (const destination of Object.values(routes)) {
    const match = matchRoutes(appRoutes, destination.path)?.at(-1)?.route
    assert.ok(match?.index || match?.path === destination.path, destination.path)
  }
  assert.equal(matchRoutes(appRoutes, '/workspace/no-such-feature').at(-1).route.path, '*')
  assert.equal(matchRoutes(appRoutes, '/no-such-feature').at(-1).route.path, '*')
  const home = await render('/')
  for (const destination of [routes.reviews, routes.extension, routes.workspace, routes.intelligence, routes.research, routes.complaints, routes.mission]) assert.ok(home.includes(`href="${destination.path}"`), destination.path)
  const download = await render(routes.extension.path)
  assert.match(download, /href="\/downloads\/internproof-chromium-preview\.zip" download/u)
  assert.match(download, /No data is transferred or synced when the site opens/u)
  assert.ok(download.includes(`href="${routes.reviews.path}"`))
  const scanner = await render('/workspace/reviews')
  assert.match(scanner, /Scan an opportunity/u)
  assert.match(scanner, /<textarea id="scan-source"[^>]*><\/textarea>/u)
  assert.match(await render(routes.research.path), /This preview has no configured research service/u)
  assert.match(await render(routes.complaints.path), /Complaint assistance/u)
})

test('Vercel fallback serves client routes without catching published static assets', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  assert.equal(config.rewrites.length, 1)
  assert.equal(config.rewrites[0].destination, '/index.html')
  const fallback = new RegExp(`^${config.rewrites[0].source}$`)
  for (const path of ['/workspace/reviews', '/workspace/reports', '/mission-control', '/terms', '/privacy', '/details']) {
    assert.ok(fallback.test(path), path)
  }
  for (const asset of [
    '/assets/app.js',
    '/downloads/internproof-chromium-preview.zip',
    '/images/hero.webp',
    '/icons/icon-48.png',
    '/sw.js',
    '/index.html',
    '/manifest.webmanifest',
    '/app.webmanifest',
    '/app-192.png',
    '/app-512.png',
    '/mark.svg',
    '/favicon.ico',
    '/robots.txt',
  ]) assert.equal(fallback.test(asset), false, asset)
})

test('terms render the required limitations and the compact footer works in public and workspace layouts', async () => {
  const terms = await render(routes.terms.path)
  assert.match(terms, /Terms &amp; Conditions/u)
  assert.match(terms, /does not legally verify employers, confirm fraud, guarantee job legitimacy/u)
  assert.match(terms, /does not file official complaints or FIRs for you/u)
  assert.match(terms, /short-lived OIDC bearer tokens/u)
  assert.match(terms, /MIT License/u)
  for (const clause of [
    'Scope &amp; Independent Project',
    'Local-First Processing &amp; Browser Storage',
    'No Employer Certification or Official Filing',
    'Community Reports &amp; Public Intelligence',
    'Optional API Tokens &amp; Third-Party Services',
    'Acceptable Use &amp; Limitation of Liability',
    'Updates &amp; Contact',
  ]) assert.ok(terms.includes(clause), clause)
  for (const id of ['terms-01', 'terms-02', 'terms-03', 'terms-04', 'terms-05', 'terms-06', 'terms-07']) {
    assert.ok(terms.includes(`href="#${id}"`), id)
    assert.ok(terms.includes(`id="${id}"`), id)
  }
  for (const summary of ['What stays on your device', 'What InternProof does NOT do', 'Your responsibility before filing']) assert.ok(terms.includes(summary), summary)
  assert.ok(terms.includes(`href="${routes.reviews.path}"`))
  assert.ok(terms.includes(`href="${routes.home.path}"`))
  for (const [label, href] of [['Privacy &amp; Limitations', routes.privacy.path], ['Terms &amp; Conditions', routes.terms.path]]) {
    assert.ok(terms.includes(`>${label}</a>`), label)
    assert.ok(terms.includes(`href="${href}"`), href)
  }
  assert.match(terms, /href="https:\/\/github\.com\/OM2412\/InternProof" target="_blank" rel="noopener noreferrer"/u)
  assert.match(terms, /Runs locally by default\. Findings describe supplied text and do not verify employers\./u)
  const termsStyles = readFileSync(new URL('../src/features/complaints/terms.css', import.meta.url), 'utf8')
  assert.match(termsStyles, /grid-template-columns: 240px minmax\(0, 72ch\)/u)
  assert.match(termsStyles, /@media \(max-width: 900px\)[\s\S]*?\.terms-toc__desktop \{ display: none; \}[\s\S]*?\.terms-toc__mobile \{ display: block/u)

  const workspace = await render(routes.reviews.path)
  assert.match(workspace, /Local-first · No login required/u)
  assert.match(workspace, /Privacy &amp; Limitations/u)
  assert.match(workspace, /Terms &amp; Conditions/u)
  assert.match(await render(routes.sync.path), /Optional OIDC Auth/u)
  assert.match(await render(routes.reports.path), /Optional OIDC Auth/u)
})

test('homepage has four complete destinations, a judge walkthrough, and an honest NightWatch link', async () => {
  const home = await render(routes.home.path)
  for (const anchor of ['product-demo', 'scan-demo', 'application-tracker', 'methodology', 'nightwatch']) {
    assert.ok(home.includes(`href="#${anchor}"`), anchor)
  }
  assert.ok(home.includes(`href="${routes.reviews.path}"`))
  assert.match(home, /Scan an offer now/u)
  assert.match(home, /NightWatch 6-hour record/u)
  const indexStart = home.indexOf('aria-label="On this page"')
  assert.notEqual(indexStart, -1)
  const hero = home.slice(0, indexStart)
  assert.equal([...hero.matchAll(/<a\b[^>]*class="[^"]*button--primary[^"]*"[^>]*>/gu)].length, 1)
  assert.match(home, /3-Step Judge Walkthrough/u)
  assert.match(home, /Paste offer/u)
  assert.match(home, /Check fee signals/u)
  assert.match(home, /Save or draft report/u)
  assert.match(home, /href="\/mission-control"/u)
  assert.match(home, /Historical schedule summary, not proof of uninterrupted six-hour execution/u)
  for (const resource of [
    'Verification &amp; Evidence Guide',
    'Chrome Extension Download',
    'Founder Story &amp; Mission',
    'Availability &amp; FAQ',
    'Terms &amp; Conditions',
    'Privacy &amp; Limitations',
  ]) assert.ok(home.includes(resource), resource)
  for (const href of ['#details-verification', '/extension', '#founder', '#details-availability', '/terms', '/workspace/privacy']) {
    assert.ok(home.includes(`href="${href.startsWith('#') ? `/${href}` : href}"`), href)
  }
  const verificationStart = home.indexOf('id="methodology"')
  const nightWatchStart = home.indexOf('04 / Engineering proof', verificationStart)
  assert.ok(verificationStart >= 0 && nightWatchStart > verificationStart)
  assert.doesNotMatch(home.slice(verificationStart, nightWatchStart), /<details\b/u)
  assert.ok((home.match(/Reporting is unavailable/gu) ?? []).length <= 1)
  const overviewStyles = readFileSync(new URL('../src/features/overview/overview.css', import.meta.url), 'utf8')
  assert.match(overviewStyles, /\.editorial-verification \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/u)
  assert.match(overviewStyles, /\.watch-slide__case h3 \{[^}]*overflow-wrap: normal; word-break: normal; hyphens: none;/u)
  assert.match(overviewStyles, /\.editorial-resource-grid \{ display: grid; grid-template-columns: repeat\(auto-fit, minmax/u)
  assert.match(overviewStyles, /\.extension-availability__title \{[^}]*font-size: clamp\(1\.75rem, 3vw, 2\.5rem\)/u)
  assert.match(await render(routes.missionControl.path), /Historical playback/u)
})

test('homepage product demo and founder links are accessible, responsive, and safe', async () => {
  const home = await render(routes.home.path)
  const walkthroughStart = home.indexOf('3-Step Judge Walkthrough')
  const demoStart = home.indexOf('id="product-demo"')
  const scanStart = home.indexOf('aria-labelledby="scan-demo"')
  assert.ok(walkthroughStart >= 0 && demoStart > walkthroughStart && scanStart > demoStart)

  const demo = home.slice(demoStart, scanStart)
  assert.match(demo, /See InternProof in action\./u)
  assert.match(demo, /<iframe\b[^>]*src="https:\/\/www\.youtube-nocookie\.com\/embed\/KnOECHaa228"/u)
  assert.match(demo, /title="InternProof product demonstration"/u)
  assert.match(demo, /loading="lazy"/u)
  assert.match(demo, /referrerPolicy="strict-origin-when-cross-origin"/u)
  assert.match(demo, /allowFullScreen=""/u)
  assert.doesNotMatch(demo, /youtube-nocookie\.com\/embed\/KnOECHaa228\?[^"]*autoplay=/u)
  assert.match(demo, /href="https:\/\/youtu\.be\/KnOECHaa228" target="_blank" rel="noopener noreferrer"/u)

  const linkedin = 'https://www.linkedin.com/in/om-singh-jadon-b92679314/'
  assert.match(home, new RegExp(`<a class="button button--secondary" href="${linkedin.replaceAll('/', '\\/')}".*?>\\s*Connect on LinkedIn`, 'u'))
  assert.ok(home.includes(`href="${linkedin}" target="_blank" rel="noopener noreferrer" aria-label="Om Singh Jadon on LinkedIn"`))
  const styles = readFileSync(new URL('../src/features/overview/overview.css', import.meta.url), 'utf8')
  assert.match(styles, /\.editorial-demo__frame \{[^}]*aspect-ratio: 16 \/ 9/u)
  assert.match(styles, /@media \(max-width: 950px\)[\s\S]*?\.editorial-demo__layout \{ grid-template-columns: minmax\(0, 1fr\); \}/u)

  const rootReadme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8')
  assert.match(rootReadme, /\[!\[Watch the InternProof demo\]\(https:\/\/img\.youtube\.com\/vi\/KnOECHaa228\/hqdefault\.jpg\)\]\(https:\/\/youtu\.be\/KnOECHaa228\)/u)
  assert.match(rootReadme, /\[Watch the InternProof product demonstration on YouTube\.\]\(https:\/\/youtu\.be\/KnOECHaa228\)/u)
  const webReadme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  assert.match(webReadme, /https:\/\/youtu\.be\/KnOECHaa228/u)
  assert.match(webReadme, /https:\/\/intern-proof-nine\.vercel\.app\//u)
  assert.match(webReadme, /https:\/\/github\.com\/OM2412\/InternProof/u)
})

test('scanner sample buttons fill fictional examples with expected analyzer classifications', async () => {
  const scanner = await render(routes.reviews.path)
  assert.match(scanner, /Fictional samples/u)
  assert.match(scanner, /Try fee trap/u)
  assert.match(scanner, /Try stipend offer/u)
  assert.match(scanner, /Scan wording/u)
  assert.equal(analyzePastedOpportunity(scannerSamples.refundableFeeTrap).kind, 'payment demand')
  assert.equal(analyzePastedOpportunity(scannerSamples.legitStipendOffer).kind, 'no-fee statement')
})

test('mobile workspace navigation stays collapsed and the layout avoids page-wide horizontal overflow', async () => {
  const scanner = await render(routes.reviews.path)
  assert.match(scanner, /aria-label="Workspace menu"/u)
  const layout = readFileSync(new URL('../src/styles/layout.css', import.meta.url), 'utf8')
  const base = readFileSync(new URL('../src/styles/base.css', import.meta.url), 'utf8')
  const workspace = readFileSync(new URL('../src/features/workspace/workspace.css', import.meta.url), 'utf8')
  assert.match(layout, /@media \(max-width: 900px\)[\s\S]*?\.nav--workspace \.nav__list \{ display: none; \}/u)
  assert.match(layout, /max-height: min\(65dvh, 30rem\)/u)
  assert.match(base, /overflow-x: clip/u)
  assert.match(workspace, /@media \(max-width: 480px\)[\s\S]*?\.workspace-main \.card \{ padding: 12px; \}/u)
})

test('optional API wake messages replace only network-timeout failures', () => {
  assert.equal(optionalApiProblem({ code: 'offline' }, 'generic failure'), optionalApiWakeMessage)
  assert.equal(optionalApiProblem({ status: 0 }, 'generic failure'), optionalApiWakeMessage)
  assert.equal(optionalApiProblem({ status: 401 }, 'expired token'), 'expired token')
  assert.equal(optionalApiProblem({ status: 503 }, 'reporting prerequisites are unavailable'), 'reporting prerequisites are unavailable')
  assert.match(optionalApiWakeMessage, /free tier cold start can take ~30s/u)
  assert.match(optionalApiWakeMessage, /Local scanning and tracking continue working offline/u)
})

test('Mission Control uses balanced stat and workflow grids at desktop, tablet and mobile widths', () => {
  const styles = readFileSync(new URL('../src/features/nightwatch/mission.css', import.meta.url), 'utf8')
  assert.match(styles, /\.mission-metrics, \.mission-workflow \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/u)
  assert.match(styles, /@media \(max-width: 900px\) \{\s*\.mission-metrics, \.mission-workflow \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}\s*\}/u)
  assert.match(styles, /@media \(max-width: 620px\) \{\s*\.mission-metrics, \.mission-workflow \{ grid-template-columns: minmax\(0, 1fr\); \}\s*\}/u)
  assert.match(styles, /@media \(max-width: 768px\)[\s\S]*?\.mission-metrics, \.mission-workflow, \.mission-outcomes \{ grid-template-columns: minmax\(0, 1fr\); \}/u)
})
