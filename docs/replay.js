'use strict'
let shop='buggy', mode='Default'
const byId=id=>document.getElementById(id)
function add(parent,tag,text,cls=''){
 const element=document.createElement(tag)
 element.className=cls
 element.textContent=text
 parent.appendChild(element)
 return element
}
function render(){
 const run=runs.find(r=>r.key===shop+mode)
 for(const btn of document.querySelectorAll('.switches button')){
   btn.setAttribute('aria-pressed',String(btn.dataset.shop===shop||btn.dataset.mode===mode))
 }
 const metrics=byId('metrics'),list=byId('checklist'),report=byId('findings')
 for(const box of [metrics,list,report])box.replaceChildren()
 const count=status=>run.checks.filter(c=>c.status===status).length
 const failures=count('failed'),skips=count('skipped')
 for(const [name,value,cls] of [['Executed',(run.checks.length-skips)+' / '+run.checks.length,''],['Passed',count('passed'),'pass'],['Failed',failures,failures?'fail':''],['Findings',run.findings.length,run.findings.length?'fail':'pass']]){
   const cell=add(metrics,'div','')
   add(cell,'small',name)
   add(cell,'span',value,cls)
 }
 byId('explain').textContent=skips?'Three field interactions were skipped until the owner reviewed the exact actions.':failures>run.findings.length?'Two checks encountered the same receipt error. GhostQA grouped them into one finding.':'The owner approved three fill and Tab sequences for this run. No forms were submitted.'
 for(const check of run.checks){
   const row=add(list,'li','','row')
   const label=add(row,'span',check.name)
   add(label,'small',(check.page==='/'?'Login':'Checkout')+(check.field?' · '+check.field:''))
   add(row,'strong',check.status,{failed:'fail',passed:'pass',skipped:'skip'}[check.status])
 }
 if(!run.findings.length){
   add(report,'h3','No confirmed findings','pass')
   add(report,'p','The login text was present and the receipt request succeeded. This result covers only the executed checks.')
   const compare=add(report,'button','Compare buggy shop →','cta')
   compare.onclick=()=>{shop='buggy';render()}
 }
 for(const item of run.findings){
   const text=item.kind==='textContains'
   const d=add(report,'details','')
   d.open=text
   add(d,'summary',text?'Missing “Reset password”':'Receipt image returned HTTP 500')
   add(d,'p',item.verdict+' · '+(item.captures-1)+' rechecks','pass')
   add(d,'p',text?'Open the login page (/). The required phrase is absent from the rendered body.':'Open /checkout. The browser requests /receipt.svg and receives HTTP 500 instead of a successful response.')
   const fig=add(d,'figure',''),im=add(fig,'img','')
   im.src=item.kind+'0.png'
   im.alt='Masked original capture of the buggy '+(text?'login page':'checkout page')
   add(fig,'figcaption','Original masked capture from the automatic run. Text and field values are obscured.')
 }
}
for(const btn of document.querySelectorAll('.switches button')){
 btn.onclick=()=>{shop=btn.dataset.shop||shop;mode=btn.dataset.mode||mode;render()}
}
render()
