'use strict'

let shop = 'buggy'
let mode = 'Default'
const byId = id => document.getElementById(id)

function add(parent, tag, text = '', cls = '') {
  const element = document.createElement(tag)
  element.className = cls
  element.textContent = text
  parent.appendChild(element)
  return element
}

const names = {
  'Page loads without browser errors': 'Page load',
  'Required page text': '“Reset password” text',
  'Required field is visible': 'Required field visibility',
  'Blur malformed email without browser errors': 'Leave malformed email field',
  'Blur empty required field without browser errors': 'Leave empty required field'
}

function renderChecks(checks) {
  const list = byId('checklist')
  list.replaceChildren()
  for (const check of checks) {
    const row = add(list, 'tr')
    const label = add(row, 'td', names[check.name] || check.name)
    if (check.field) add(label, 'small', check.field === 'address' ? 'Delivery address' : check.field)
    add(row, 'td', check.page === '/' ? 'Login' : 'Checkout')
    const state = add(add(row, 'td'), 'span', check.status[0].toUpperCase() + check.status.slice(1), 'outcome')
    state.dataset.result = check.status
  }
}

function renderFindings(findings) {
  const report = byId('findings')
  report.replaceChildren()
  if (!findings.length) {
    add(report, 'h3', 'No confirmed findings', 'pass')
    add(report, 'p', 'The login text was present and the receipt request succeeded. Only executed checks are included.')
    const compare = add(report, 'button', 'Compare buggy shop →', 'quiet')
    compare.onclick = () => {
      shop = 'buggy'
      render()
      document.querySelector('[data-shop="buggy"]').focus()
    }
  }
  for (const item of findings) {
    const text = item.kind === 'textContains'
    const detail = add(report, 'details')
    detail.open = text
    add(detail, 'summary', text ? 'Missing “Reset password”' : 'Receipt image returned HTTP 500')
    add(detail, 'p', item.verdict + ' · ' + (item.captures - 1) + ' rechecks', 'fail')
    add(detail, 'p', text
      ? 'Open the login page (/). The rendered page is missing the required text.'
      : 'Open /checkout. The request for /receipt.svg returns HTTP 500.')
    const figure = add(detail, 'figure')
    const image = add(figure, 'img')
    image.src = item.kind + '0.png'
    image.alt = 'Masked capture of the buggy ' + (text ? 'login page' : 'checkout page')
    add(figure, 'figcaption', 'Original automatic run · Text and fields masked')
  }
}

function render() {
  const run = runs.find(r => r.key === shop + mode)
  for (const btn of document.querySelectorAll('.switches button')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.shop === shop || btn.dataset.mode === mode))
  }
  const metrics = byId('metrics')
  metrics.replaceChildren()
  const count = status => run.checks.filter(c => c.status === status).length
  const failed = count('failed')
  const skipped = count('skipped')
  for (const [name, value, cls] of [
    ['Executed', run.checks.length - skipped, ''],
    ['Passed', count('passed'), 'pass'],
    ['Failed', failed, failed ? 'fail' : ''],
    ['Findings', run.findings.length, '']
  ]) {
    const cell = add(metrics, 'div')
    add(cell, 'small', name)
    const number = add(cell, 'strong', value, cls)
    if (name === 'Executed') add(number, 'span', ' / ' + run.checks.length)
  }
  byId('explain').textContent = skipped
    ? skipped + ' field interactions were skipped because they needed approval.'
    : failed > run.findings.length
      ? 'Two checks encountered the same receipt error. GhostQA grouped them into one finding.'
      : 'The owner approved three fill and Tab sequences. No forms were submitted.'
  renderChecks(run.checks)
  renderFindings(run.findings)
}

for (const btn of document.querySelectorAll('.switches button')) {
  btn.onclick = () => {
    shop = btn.dataset.shop || shop
    mode = btn.dataset.mode || mode
    render()
  }
}
render()
