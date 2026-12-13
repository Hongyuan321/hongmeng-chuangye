const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const Batch=require('./batch-core')

// Minimal DOM fixture. Unknown ids throw so markup and controller cannot drift.
// Run the real controller and use a second context to exercise reloading.
function boot(data=new Map()) {
  class Element {
    constructor(tag){
      this.tag=tag
      this.children=[]
      this.dataset={}
      this.style={}
      this.value=''
      this.checked=false
      this.hidden=false
      this.textContent=''
    }
    showModal(){this.open=true}
    close(){this.open=false}
    append(...nodes){this.children.push(...nodes)}
    replaceChildren(...nodes){this.children=nodes}
    setAttribute(k,v){this[k]=v}
    querySelectorAll(tag){return this.children.flatMap(c=>c.tag===tag?[c]:c.querySelectorAll(tag))}
  }
  const html=fs.readFileSync(__dirname+'/batch.html','utf8')
  const ids={}
  for(const match of html.matchAll(/<(\w+)[^>]*\sid="([^"]+)"/g)){
    if(ids[match[2]])throw Error('Duplicate '+match[2])
    ids[match[2]]=new Element(match[1])
  }
  const document={
    createElement:t=>new Element(t),
    getElementById:id=>{if(!ids[id])throw Error('Missing '+id);return ids[id]}
  }
  const localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
  const alerts=[]
  const window={scrollTo(){},addEventListener(){}}
  vm.runInNewContext(fs.readFileSync(__dirname+'/batch-ui.js','utf8'),
    {document,window,localStorage,alert:s=>alerts.push(s),confirm:()=>true,Batch})
  return {ids,alerts,update:k=>ids.workspace.oninput({target:ids[k]})}
}
test('rehearsal amounts and guarded quote',()=>{
  const {ids:x,update}=boot()
  assert.equal(x.balance.textContent,'¥80.50')
  assert.match(x.totals.textContent,/6 单 · 28 杯/)
  assert.match(x.limit.textContent,/0.55/)
  const before=x.quote.textContent
  x.drop.value='1'
  x.drop.oninput({stopPropagation(){}})
  assert.match(x.limit.textContent,/6.50/)
  assert.equal(x.quote.textContent,before)
  x.text.value+='\nK01 A3 B2'
  update('text')
  assert.equal(x.copy.disabled,true)
  assert.equal(x.printPage.textContent,'')
  x.reviewed.checked=true
  update('reviewed')
  assert.equal(x.copy.disabled,false)
  assert.equal(x.balance.textContent,'¥77.00')
  x.text.value+='\nK01 取消'
  update('text')
  assert.equal(x.reviewed.checked,false)
  assert.equal(x.balance.textContent,'¥58.50')
  assert.equal(x.lock.disabled,true)
})
test('handoff, manual save, reload and undo',()=>{
  const data=new Map()
  const {ids:x}=boot(data)
  x.lock.onclick()
  x.search.value='K01'
  x.search.oninput()
  assert.equal(x.handoffs.children.length,1)
  x.handoffs.children[0].children[1].onclick()
  x.save.onclick()
  const {ids:y,alerts}=boot(data)
  assert.equal(y.workspace.hidden,true)
  assert.match(y.progress.textContent,/1 \/ 6 单，共 6 杯/)
  y.unlock.onclick()
  assert.equal(alerts.length,1)
  assert.equal(y.workspace.hidden,true)
  y.handoffs.children[0].children[1].onclick()
  y.unlock.onclick()
  assert.equal(y.workspace.hidden,false)
  y.remove.onclick()
  assert.equal(data.size,0)
})
test('invalid paste clears every stale output and blocks delivery',()=>{
  const {ids:x,update}=boot()
  x.text.value+='\nK07 A?'
  update('text')
  assert.equal(x.print.disabled,true)
  assert.equal(x.copy.disabled,true)
  assert.equal(x.sandbox.hidden,true)
  assert.equal(x.printPage.textContent,'')
  assert.equal(x.balance.textContent,'—')
  assert.match(x.issues.textContent,/第 7 行/)
})

test('a stale tab cannot overwrite or delete a newer handoff',()=>{
  const data=new Map()
  const a=boot(data),b=boot(data)
  a.ids.lock.onclick()
  a.ids.handoffs.children[0].children[1].onclick()
  a.ids.save.onclick()
  b.ids.save.onclick()
  b.ids.remove.onclick()
  assert.equal(b.alerts.length,2)
  assert.match(boot(data).ids.progress.textContent,/1 \/ 6 单，共 6 杯/)
})

test('checked-in offline copy matches the source and has no external includes',()=>{
  const build=require('./build.cjs')
  const read=name=>fs.readFileSync(__dirname+'/'+name,'utf8')
  const copy=read('coubei.html').replace(/\r\n/g,'\n')
  assert.equal(copy.trim(),build(read).trim())
  assert.doesNotMatch(copy,/<script src=|<link rel="stylesheet"/i)
})

test('pending view and label count follow pickup changes',()=>{
  const {ids:x}=boot()
  x.lock.onclick()
  x.labels.onclick()
  assert.equal(x.tickets.children.length,28)
  x.remaining.onclick()
  x.handoffs.children[0].children[1].onclick()
  assert.equal(x.handoffs.children.length,5)
  assert.equal(x.tickets.children.length,22)
  x.remaining.onclick()
  x.handoffs.children[0].children[1].onclick()
  assert.equal(x.tickets.children.length,28)
})

test('counteroffer never changes agreed prices or overwrites the quote',()=>{
  const {ids:x}=boot(), quote=x.quote.textContent
  x.alternative.value='245'
  x.alternative.oninput({stopPropagation(){}})
  assert.match(x.decision.textContent,/244\.76/)
  x.drop.value='1'
  x.drop.oninput({stopPropagation(){}})
  assert.match(x.decision.textContent,/不达标/)
  assert.equal(x.quote.textContent,quote)
})

test('new round clears previous customer, handoff, inventory and price comparison state',()=>{
 const data=new Map(),{ids:x}=boot(data)
 x.lock.onclick()
 x.handoffs.children[0].children[1].onclick()
 x.save.onclick()
 x.reuse.onclick()
 assert.equal(x.workspace.hidden,false)
 assert.equal(x.delivery.hidden,true)
 for(const k of ['title','pickup','text','fee','capacity','goal','alternative','search'])assert.equal(x[k].value,'')
 assert.equal(x.slip.textContent,'')
 assert.equal(x.handoffs.children.length,0)
 assert.equal(x.copy.disabled,true)
 const fields=x.menu.children[0].querySelectorAll('input')
 assert.equal(fields[0].value,'茉莉鲜奶茶 · 微糖')
 assert.equal(fields[2].value,'6.50')
 assert.equal(fields[3].value,'')
 assert.match(boot(data).ids.progress.textContent,/1 \/ 6 单/)
 x.save.onclick()
 const saved=JSON.parse([...data.values()][0])
 assert.equal(saved.done.length,0)
 assert.equal(saved.locked,false)
 assert.equal(saved.input.text,'')
})

test('strict mode survives save and blocks unsigned rows',()=>{
 const data=new Map(),{ids,update}=boot(data)
 ids.strict.checked=true
 update('strict')
 assert.ok(ids.lock.disabled)
 ids.save.onclick()
 const restored=boot(data).ids
 assert.ok(restored.strict.checked)
 assert.ok(restored.copy.disabled)
 assert.match(restored.issues.textContent,/缺少版本/)
})
test('import validates before replacing the work area and opens the right pickup list',async()=>{
 const {ids:x}=boot()
 const apply=raw=>x.restoreFile.onchange({target:{files:[{size:raw.length,text:async()=>raw}]}})
 const original=x.quote.textContent
 await apply('wrong')
 assert.match(x.restoreStatus.textContent,/恢复失败/)
 assert.equal(x.quote.textContent,original)
 const sample={title:'西门队',pickup:'周三',capacity:'30',goal:'0',fee:'0',
  items:[{id:'A',name:'茶',price:'9',cost:'4',stock:'9'}],text:'J01 A2\nJ02 A3'}
 await apply(Batch.backup(sample,new Set(['J01'])))
 assert.equal(x.workspace.hidden,true)
 assert.match(x.slip.textContent,/西门队/)
 assert.match(x.progress.textContent,/1 \/ 2 单，共 2 杯/)
 assert.match(x.state.textContent,/未保存/)
})

test('pickup never records payment, recorded amounts survive reload and reset per round',()=>{
 const data=new Map(),{ids:x}=boot(data)
 x.lock.onclick()
 x.handoffs.children[0].children[1].onclick()
 assert.match(x.accounts.textContent,/未核 6 单/)
 x.handoffs.children[0].children[2].onclick()
 assert.equal(x.recordPay.disabled,true)
 x.paidFull.onclick()
 x.recordPay.onclick()
 assert.match(x.accounts.textContent,/净收 ¥58.00/)
 x.save.onclick()
 const {ids:y}=boot(data)
 assert.match(y.accounts.textContent,/净收 ¥58.00/)
 y.exceptions.onclick()
 assert.equal(y.handoffs.children.length,5)
 y.reuse.onclick()
 assert.equal(y.accounts.textContent,'')
 y.save.onclick()
 assert.equal(JSON.parse([...data.values()][0]).ledger.length,0)
})
test('unconfirmed and invalid adjustments do not change actual recorded amounts',()=>{
 const {ids:x}=boot()
 x.lock.onclick()
 x.handoffs.children[0].children[2].onclick()
 x.paidFull.onclick()
 x.refunded.value='60'
 x.refunded.oninput()
 assert.equal(x.recordPay.disabled,true)
 x.cancelPay.onclick()
 assert.match(x.accounts.textContent,/未核 6 单/)
 x.handoffs.children[0].children[2].onclick()
 x.paidZero.onclick()
 x.recordPay.onclick()
 assert.match(x.accounts.textContent,/少收 ¥58.00/)
 x.handoffs.children[0].children[2].onclick()
 x.undoPay.onclick()
 assert.match(x.accounts.textContent,/未核 6 单/)
})

test('refund, price reduction and overpayment survive a portable handoff',async()=>{
 const data=new Map(),{ids:x}=boot(data)
 x.lock.onclick()
 for(const [i,received,refunded,reduction] of [[0,'58','8','8'],[1,'45','0','0']]){
   x.handoffs.children[i].children[2].onclick()
   x.received.value=received
   x.refunded.value=refunded
   x.reduction.value=reduction
   x.recordPay.onclick()
 }
 x.save.onclick()
 const s=JSON.parse([...data.values()][0])
 const raw=Batch.backup(s.input,s.done,s.ledger)
 const y=boot().ids
 await y.restoreFile.onchange({target:{files:[{size:raw.length,text:async()=>raw}]}})
 assert.match(y.accounts.textContent,/净收 ¥95.00 · 未核 4 单/)
 assert.match(y.accounts.textContent,/多收 ¥1.00/)
 assert.doesNotMatch(y.printPage.textContent,/减免|退款|已核|95\.00/)
 assert.equal(y.slip.textContent,x.slip.textContent)
})

test('organizer pays for six orders, all six pickups remain independent',()=>{
 const data=new Map(),{ids:x}=boot(data)
 x.lock.onclick()
 x.groupPay.onclick()
 x.paidFull.onclick()
 x.recordPay.onclick()
 assert.match(x.accountSummary.textContent,/整团 · 已核平/)
 assert.match(x.accounts.textContent,/254.00/)
 assert.equal(x.handoffs.children.length,6)
 assert.equal(x.handoffs.children[0].children.length,2)
 x.handoffs.children[0].children[1].onclick()
 x.save.onclick()
 const {ids:y}=boot(data)
 assert.match(y.accounts.textContent,/254.00/)
 assert.match(y.progress.textContent,/1 \/ 6 单/)
 y.groupPay.onclick()
 y.undoPay.onclick()
 assert.equal(y.handoffs.children[0].children.length,3)
 y.handoffs.children[1].children[2].onclick()
 y.paidFull.onclick()
 y.recordPay.onclick()
 assert.equal(y.groupPay.disabled,true)
 assert.equal(y.exceptions.hidden,false)
})
