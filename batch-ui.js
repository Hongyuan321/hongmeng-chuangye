'use strict'
const $ = id => document.getElementById(id)
const keys = ['title','pickup','capacity','fee','goal','text']
const storeKey = 'coubei.batch.v1'
const cash = Batch.cash
let pendingOnly=false
let ledger=[],exceptionsOnly=false,editing=null
let savedVersion = null
let locked = null, done = new Set(), dirty = false, report = null
function example() {
  return {
    title:'青柠茶社 · 球队训练日', pickup:'周五 16:00 东门集合，提前一小时确认',
    capacity:'45', fee:'18', goal:'65',
    items:[
      {id:'A',name:'茉莉鲜奶茶 · 微糖',price:'10',cost:'6.5',stock:'24'},
      {id:'B',name:'青柠乌龙 · 少冰',price:'9',cost:'5',stock:'20'},
      {id:'C',name:'原叶红茶 · 无糖',price:'7',cost:'4.5',stock:'12'}
    ],
    text:'K01 A4 B2\nK02 A3 C2\nK03 B5\nK04 A2 C2\nK05 A1 B2 C1\nK06 A2 B2'
  }
}
function node(type, text, cls) {
  const n = document.createElement(type)
  if (text !== undefined) n.textContent = text
  if (cls) n.className = cls
  return n
}
function notice(s) { $('notice').textContent = s }
function mark() {
  dirty = true
  $('state').textContent = '有未保存的修改'
  notice('')
}
function addItem(item) {
  const box = node('div',undefined,'product')
  box.dataset.id = item.id
  for (const [k,label] of [['name',item.id+' · 品名与规格'],['price','团价 / 杯'],['cost','成本 / 杯'],['stock','可做杯数']]) {
    const field = node('label',label,k==='name'?'name':'')
    const input = node('input')
    input.dataset.key = k
    input.value = item[k] ?? ''
    input.maxLength = k==='name'?30:8
    if (k!=='name') input.inputMode = k==='stock'?'numeric':'decimal'
    field.append(input)
    box.append(field)
    if (k==='name') {
      const remove = node('button','移除 '+item.id)
      remove.onclick = () => {
        if ($('menu').children.length===1) return alert('请保留至少一款饮品')
        if (!confirm('移除 '+item.id+'？已有接龙请同步调整。')) return
        box.remove()
        changed()
      }
      box.append(remove)
    }
  }
  $('menu').append(box)
}
function read() {
  const items = Array.from($('menu').children, box => {
    const item = {id:box.dataset.id}
    for (const f of box.querySelectorAll('input')) item[f.dataset.key] = f.value
    return item
  })
  return {...Object.fromEntries(keys.map(k=>[k,$(k).value])), items, strict:$('strict').checked, reviewed:$('reviewed').checked}
}
function hideQR(){
  $('qrPanel').hidden=true
  $('shareURL').value=''
  $('qrNote').textContent=''
}
function load(d) {
  hideQR()
  locked=null
  done.clear()
  ledger=[]
  exceptionsOnly=false
  editing=null
  $('accounts').textContent=$('accountSummary').textContent=''
  for(const key of ['received','refunded','reduction','preview','paymentTitle']){
    if(['received','refunded','reduction'].includes(key))$(key).value=''
    else $(key).textContent=''
  }
  pendingOnly=false
  $('labelPreview').hidden=true
  $('tickets').replaceChildren()
  $('backupState').textContent='备份含成本、收退款与领取码，请勿对外分享。'
  $('restoreStatus').textContent=''
  $('slip').textContent=$('progress').textContent=$('labelCount').textContent=''
  $('decision').textContent=$('limit').textContent=$('worst').textContent=''
  $('manualText').value=''
  $('handoffs').replaceChildren()
  $('menuInfo').textContent=''
  $('workspace').hidden=false
  $('delivery').hidden=true
  $('search').value=''
  $('drop').value='0'
  $('alternative').value=''
  for (const k of keys) $(k).value=d[k]??''
  $('menu').replaceChildren()
  d.items.forEach(addItem)
  $('strict').checked=d.strict===true
  $('reviewed').checked=d.reviewed===true
  render()
}
function changed(e) {
  if (locked) return
  if(e?.target===$('scanBase')){hideQR();return}
  if(e?.target!==$('text')&&e?.target!==$('strict')&&e?.target!==$('reviewed'))hideQR()
  if (e?.target!==$('reviewed')) $('reviewed').checked=false
  mark()
  render()
}
function render() {
  const d = read()
  report=null
  $('customerStatus').textContent=''
  $('sandbox').hidden=true
  $('issues').textContent=$('totals').textContent=$('formula').textContent=$('risk').textContent=''
  $('quote').textContent='核对完成后生成对外清单。'
  $('printPage').textContent=''
  $('balance').textContent='—'
  $('flag').textContent='待核对'
  $('audit').textContent=''
  $('changes').replaceChildren()
  $('prep').replaceChildren()
  $('meter').hidden=$('reviewBox').hidden=true
  $('lock').disabled=$('copy').disabled=$('print').disabled=true
  $('add').disabled=d.items.length>=12
  try {report=Batch.analyze(d)} catch(e){ $('issues').textContent=e.message; return }
  const r=report
  for (const c of r.changes) $('changes').append(node('div',c.code+' · 第 '+c.from+' 行 → 第 '+c.to+' 行'+(c.cancelled?' 已取消':' 整单替换')))
  $('reviewBox').hidden=!r.changes.length || r.invalid===true
  if (r.invalid) { $('issues').textContent=r.errors.join('\n');return }
  $('audit').textContent='当前版本 '+r.version+' · 已核验 '+(r.orders.length-r.manual.length)+' 单'+(r.manual.length?'，另有 '+r.manual.length+' 单未带版本，请人工核价。':'。')
  $('balance').textContent=cash(r.balance)
  $('flag').textContent=r.ok?'可确认':'暂缓接单'
  $('totals').textContent=r.orders.length+' 单 · '+r.units+' 杯 / 可做 '+d.capacity+' 杯'
  $('meter').hidden=false
  $('bar').style.width=Math.min(100,100*r.units/Number(d.capacity))+'%'
  $('bar').style.background=r.units>Number(d.capacity)?'#f8bb88':''
  $('formula').textContent='收入 '+cash(r.sales)+' − 单杯成本合计 '+cash(r.costs)+' − 整单费用 '+cash(r.fee)
  $('issues').textContent=r.issues.join('\n')
  for(const row of r.rows){
    const line=node('div',undefined,'flex')
    line.append(node('span',row.id+'　'+row.name),node('strong',row.qty+' / '+row.stock+' 杯'))
    $('prep').append(line)
  }
  $('risk').textContent=r.ok?
    '结余达标最多能承受任意 '+r.tolerance+' 单退出。若 '+r.worst.code+' 单独退出，剩余结余 '+cash(r.balance-r.worst.margin)+'。':
    '先解决待核对项，再评估整笔退单风险。'
  if (!r.ok) return
  $('sandbox').hidden=false
  $('drop').max=String(r.orders.length-1)
  $('reserves').replaceChildren()
  for(const k of [0,1,2,3].filter(k=>k<r.orders.length)){
    const b=node('button',k===0?'无人退出':'退出 '+k+' 单')
    b.onclick=()=>{$('drop').value=String(k);showStress()}
    $('reserves').append(b)
  }
  showStress()
  $('quote').textContent=$('printPage').textContent=Batch.publicText(r)
  $('lock').disabled=$('copy').disabled=$('print').disabled=false
}
function showStress(){
  if(!report?.ok)return
  const raw=String($('drop').value)
  const k=Number(raw)
  $('worst').textContent=''
  $('decision').textContent=''
  if(!/^\d{1,3}$/.test(raw)||k>=report.orders.length){
    $('limit').textContent='请输入 0 到 '+(report.orders.length-1)+' 的整数'
    return
  }
  const r=report
  const best=Batch.maxDiscount(r,k)
  const test=best||Batch.stress(r,k)
  $('limit').textContent=best?
    '每杯最多再让 '+cash(best.discount)+'，原单共省 '+cash(best.discount*r.units)+'。':
    '当前价格也无法覆盖这次退单，最坏情况下还差 '+cash(r.goal-test.after)+'。'
  const codes=test.ranking.map(x=>x.code)
  $('worst').textContent=(codes.length?codes.slice(0,6).join('、')+(codes.length>6?' 等 '+codes.length+' 单':'')+' 退出后':'无人退出时')+
    '，按此情景最低结余 '+cash(test.after)+'，目标 '+cash(r.goal)+'。'
  const offer=$('alternative').value.trim()
  if(!offer)return
  try{
    const c=Batch.compareOffer(r,k,offer)
    $('decision').textContent=c.minTotal===null?
      '当前价格在预留退单后已不达标，请先确认参与人数。':
      c.gap<=0?'本单已经不高于对方实付，价差 '+cash(-c.gap)+'，无需再降。':
      c.possible?'每杯再减 '+cash(c.needed)+' 可跟价，总价 '+cash(c.price)+'。预留退单后最低结余 '+cash(c.outcome.after)+'。':
      '不建议跟价。保持目标时，整单最低可报 '+cash(c.minTotal)+'，高于对方实付。'
  }catch(e){$('decision').textContent=e.message}
}
$('drop').oninput=$('alternative').oninput=e=>{e.stopPropagation();showStress()}
async function copyText(s,button){
  if(!s)return
  try{
    await navigator.clipboard.writeText(s)
    const label=button.textContent
    button.textContent='已复制'
    setTimeout(()=>{button.textContent=label},1500)
  }catch{
    $('manualText').value=s
    $('manual').showModal()
    $('manualText').select()
  }
}
function drawLabels(){
  const tickets=Batch.labels(report,done)
  $('labelCount').textContent='待领 '+tickets.length+' 张 · 按品项分组'
  $('printLabels').disabled=!tickets.length
  $('tickets').replaceChildren()
  for(const x of tickets){
    const card=node('div',undefined,'ticket')
    const head=node('div',undefined,'flex')
    head.append(node('strong',x.code),node('span',x.seq+' / '+x.quantity))
    card.append(head,node('div',x.id+' · '+x.name),node('small',locked.title))
    $('tickets').append(card)
  }
}
$('labels').onclick=()=>{
  $('labelPreview').hidden=!$('labelPreview').hidden
  $('labels').textContent=$('labelPreview').hidden?'预览待领杯贴':'关闭杯贴预览'
  if(!$('labelPreview').hidden)drawLabels()
}
$('remaining').onclick=()=>{
  pendingOnly=!pendingOnly
  showDelivery()
}
$('printLabels').onclick=()=>{
  if(!locked||$('labelPreview').hidden)return
  drawLabels()
  if($('printLabels').disabled)return
  document.body.classList.add('printing-labels')
  try{window.print()}finally{document.body.classList.remove('printing-labels')}
}
function openPayment(o){
  editing=o
  $('paymentTitle').textContent=(o.code==='@GROUP'?'整团':o.code)+' · 原价 '+cash(o.total)
  $('undoPay').disabled=!o.checked
  $('received').value=o.checked?(o.received/100).toFixed(2):''
  $('refunded').value=o.checked?(o.refunded/100).toFixed(2):'0'
  $('reduction').value=o.checked?(o.reduction/100).toFixed(2):'0'
  previewPayment()
  $('payment').showModal()
}
function previewPayment(){
  $('recordPay').disabled=true
  if(!editing)return
  if(!$('received').value.trim()){
    $('preview').textContent='请填实际累计收款，确认未收才填 0。'
    return
  }
  try{
    const next={code:editing.code}
    for(const k of ['received','refunded','reduction'])next[k]=Batch.readAmount($(k).value)
    const clean={code:editing.code,total:editing.total}
    const row=Batch.reconcile({orders:[clean]},[next]).rows[0]
    $('preview').textContent='应收 '+cash(row.due)+' · 净收 '+cash(row.net)+' · '+row.status
    $('recordPay').disabled=false
    return next
  }catch(error){$('preview').textContent=error.message}
}
function commitPayment(next){
  ledger=ledger.filter(x=>x.code!==editing.code)
  if(next)ledger.push(next)
  $('payment').close()
  editing=null
  $('backupState').textContent='对账已修改，请重新保存或备份。'
  mark()
  showDelivery()
}
for(const k of ['received','refunded','reduction'])$(k).oninput=previewPayment
$('cancelPay').onclick=()=>$('payment').close()
$('recordPay').onclick=()=>{
  const next=previewPayment()
  if(next)commitPayment(next)
}
$('undoPay').onclick=()=>{
  if(editing?.checked&&confirm('仅清除 '+(editing.code==='@GROUP'?'整团':editing.code)+' 的本地对账记录？不会发生实际退款。'))commitPayment(null)
}
function fillReceipt(full){
  if(editing.checked&&(editing.refunded||editing.reduction)&&!confirm('将清空已填的累计退款与减免，仍需点记录才生效。继续吗？'))return
  $('received').value=full?(editing.total/100).toFixed(2):'0'
  $('refunded').value=$('reduction').value='0'
  previewPayment()
}
$('paidFull').onclick=()=>fillReceipt(true)
$('paidZero').onclick=()=>fillReceipt(false)
$('groupPay').onclick=()=>{
  if(!locked)return
  const result=Batch.reconcile(locked,ledger)
  if(ledger.length&&!result.group)return alert('已有逐码记录，不可叠加整团付款。')
  openPayment(result.group?result.rows[0]:{code:'@GROUP',total:report.sales,checked:false})
}
$('exceptions').onclick=()=>{
  exceptionsOnly=!exceptionsOnly
  if(exceptionsOnly){pendingOnly=false;$('search').value=''}
  showDelivery()
}
$('ledgerExport').onclick=()=>{
  const a=node('a')
  a.href=URL.createObjectURL(new Blob([Batch.ledgerCSV(locked,done,ledger)],{type:'text/csv;charset=utf-8'}))
  a.download='coubei-ledger-'+report.version+'.local.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function showDelivery(){
  $('workspace').hidden=true
  $('labels').textContent=$('labelPreview').hidden?'预览待领杯贴':'关闭杯贴预览'
  $('remaining').textContent=pendingOnly?'显示全部':'只看待领'
  if(!$('labelPreview').hidden)drawLabels()
  $('delivery').hidden=false
  $('slip').textContent=locked.summary
  $('printPage').textContent=locked.summary
  $('handoffs').replaceChildren()
  const term=$('search').value.trim().toUpperCase()
  const p=Batch.progress(locked,done)
  $('progress').textContent='已领 '+p.count+' / '+p.total+' 单，共 '+p.units+' 杯'
  const {rows,totals:t,group}=Batch.reconcile(locked,ledger)
  $('groupPay').textContent=group?'修改整团对账':'整团对账'
  $('groupPay').disabled=!!ledger.length&&!group
  $('exceptions').hidden=group
  if(group)exceptionsOnly=false
  $('accountSummary').textContent=group?'整团 · '+rows[0].status:'已核平 '+t.settled+' / '+p.total+' 单'
  $('accounts').textContent=[
    '已核净收 '+cash(t.net)+' · 未核 '+t.unknown+' 单（原价 '+cash(t.unchecked)+'）',
    '收款 '+cash(t.received)+' · 已退 '+cash(t.refunded)+' · 减免 '+cash(t.reduction),
    '少收 '+cash(t.short)+' · 多收 '+cash(t.over)
  ].join('\n')
  $('exceptions').textContent=exceptionsOnly?'显示所有对账状态':'只看未核与差额'
  for(const o of (group?locked.orders:rows)){
    if(exceptionsOnly&&o.checked&&!o.short&&!o.over)continue
    if(!o.code.includes(term))continue
    const taken=done.has(o.code)
    if(pendingOnly&&taken)continue
    const card=node('div',undefined,taken?'flex done':'flex')
    const info=node('div')
    info.append(node('strong',o.code+'　'+o.parts),node('p',o.quantity+' 杯 · '+cash(o.total)))
    const b=node('button',taken?'已领 · 撤销':'确认领取')
    b.setAttribute('aria-label',o.code+' '+b.textContent)
    b.onclick=()=>{
      if(taken){
        if(!confirm('撤销 '+o.code+' 的领取标记？'))return
        done.delete(o.code)
      }else done.add(o.code)
      $('backupState').textContent='领取进度已变更，切换前请重新备份。'
      mark()
      showDelivery()
    }
    card.append(info,b)
    if(!group){
      const payment=node('button',o.status+' · 对账',o.over||o.short?'need':'check')
      payment.setAttribute('aria-label',o.code+' '+payment.textContent)
      payment.onclick=()=>openPayment(o)
      card.append(payment)
    }
    $('handoffs').append(card)
  }
  if(!$('handoffs').children.length)$('handoffs').append(node('p',exceptionsOnly?'没有匹配的未核或差额订单':pendingOnly?'没有匹配的待领订单':'未找到匹配取杯码'))
}
$('workspace').oninput=changed
$('add').onclick=()=>{
  const id=Array.from('ABCDEFGHIJKL').find(c=>!read().items.some(x=>x.id===c))
  if(!id)return
  addItem({id})
  changed()
  $('menu').lastElementChild.querySelector('input').focus()
}
$('makeQR').onclick=()=>{
  hideQR()
  try{
    const d=read(),url=Batch.scanLink(d,$('scanBase').value.trim())
    const Q=qrcodegen.QrCode
    const matrix=Q.encodeText(url,Q.Ecc.MEDIUM)
    const canvas=$('qr'),step=8
    canvas.width=canvas.height=(matrix.size+8)*step
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='white'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.fillStyle='#000000'
    for(let y=0;y<matrix.size;y++)for(let x=0;x<matrix.size;x++){
      if(matrix.getModule(x,y))ctx.fillRect((x+4)*step,(y+4)*step,step,step)
    }
    $('shareURL').value=url
    $('qrPanel').hidden=false
    $('qrNote').textContent='菜单 '+Batch.revision(d)+' · '+new URL(url).host+
      (matrix.size>100?' · 内容较长，建议使用原图或直接分享链接。':' · 生成成功，尚未检查网址能否访问。')
  }catch(e){$('qrNote').textContent=e.message}
}
$('saveQR').onclick=()=>{
  if($('qrPanel').hidden)return
  const a=node('a')
  a.href=$('qr').toDataURL('image/png')
  a.download='coubei-'+Batch.revision(read())+'.png'
  a.click()
}
$('copyURL').onclick=()=>copyText($('shareURL').value,$('copyURL'))
$('customer').onclick=()=>{
  try{
    const page=Batch.customerPage(read())
    const a=node('a')
    a.href=URL.createObjectURL(new Blob([page],{type:'text/html;charset=utf-8'}))
    a.download='coubei-order-'+Batch.revision(read())+'.html'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
    $('customerStatus').textContent='请核对点单页后再分享，版本号为 '+Batch.revision(read())+'。对方无法打开 HTML 时请改用文字模板。'
  }catch(e){$('customerStatus').textContent=e.message}
}
$('request').onclick=()=>{
  try{
    const d=read()
    if(!d.title.trim()||!d.pickup.trim())throw Error('请先填写团单名称和交付说明')
    const menu=Batch.menu(d.items)
    copyText([d.title+' · 意向接龙',...menu.map(i=>i.id+' '+i.name+' '+cash(i.price)+'/杯'),d.pickup,
      '请用唯一取杯码，每行一单，如 K01 '+menu[0].id+'2。改单请用同码重发全部品项，取消请发 K01 取消。最终以门店确认为准。'].join('\n'),$('request'))
  }catch(e){alert(e.message)}
}
$('copy').onclick=()=>copyText(Batch.publicText(report),$('copy'))
$('print').onclick=()=>{if(report?.ok)window.print()}
$('lock').onclick=()=>{
  render()
  if(!report?.ok)return
  locked=Batch.manifest(report)
  mark()
  showDelivery()
  window.scrollTo(0,0)
}
$('search').oninput=showDelivery
$('unlock').onclick=()=>{
  if(ledger.length)return alert('已有对账记录。请先下载交付备份，修改订单请另开新团，避免覆盖账目。')
  if(done.size)return alert('已有领取记录。请先核实并逐笔撤销领取，或导出记录后新建团单。')
  locked=null
  pendingOnly=false
  $('labelPreview').hidden=true
  $('tickets').replaceChildren()
  $('search').value=''
  $('workspace').hidden=false
  $('delivery').hidden=true
  mark()
  render()
}
$('download').onclick=()=>{
  const link=node('a')
  link.href=URL.createObjectURL(new Blob([Batch.csv(locked,done)],{type:'text/csv;charset=utf-8'}))
  link.download='coubei-pickup.csv'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
$('backup').onclick=()=>{
  if(!locked)return
  try{
    const payload=Batch.backup(read(),done,ledger)
    const link=node('a')
    link.href=URL.createObjectURL(new Blob([payload],{type:'application/json'}))
    const time=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)
    link.download='coubei-handoff-'+report.version+'-'+time+'Z.local.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),5000)
    $('backupState').textContent='已请求下载，已领 '+done.size+' 单。请确认文件已保存，仅门店内部使用。'
  }catch(error){$('backupState').textContent=error.message}
}
$('restoreChoose').onclick=()=>$('restoreFile').click()
$('restoreFile').onchange=async e=>{
  const f=e.target.files[0]
  e.target.value=''
  if(!f)return
  try{
    if(f.size>600000)throw Error('备份过大')
    const record=Batch.restore(await f.text())
    const before=Batch.analyze(record.input)
    const parts=[record.input.title+' · '+record.input.pickup,
      new Date(record.savedAt).toLocaleString()+' 的备份',
      record.units+' 杯 · '+cash(record.sales)+' · 已领 '+record.done.length+' / '+before.orders.length+' 单',
      (record.ledger[0]?.code==='@GROUP'?'整团 · ':'逐码 · ')+'已核净收 '+cash(record.totals.net)+' · 未核 '+record.totals.unknown+' 单',
      '将替换当前页面，不合并进度。请核对是否为最新备份。']
    if(dirty)parts.push('当前还有未保存修改，建议取消并先保存。')
    if(!confirm(parts.join('\n')))return
    load(record.input)
    locked=Batch.manifest(report)
    done=new Set(record.done)
    ledger=record.ledger
    showDelivery()
    mark()
    notice('已恢复交付备份。请核对实物和领取进度，确认后再保存到本机。')
    window.scrollTo(0,0)
  }catch(error){$('restoreStatus').textContent='恢复失败：'+error.message}
}
function start(d,usingMenu=false){
  const remaining=locked?locked.orders.length-done.size:0
  const purpose=usingMenu?'沿用 '+d.items.length+' 款饮品开新团？请重填库存、时段产能、交付信息、费用和目标。':'替换当前团单？'
  if(!confirm([purpose,remaining?'仍有 '+remaining+' 笔待领取，请先下载最新交付备份。':'',
    '未保存的进度会丢失。旧存档在下次保存时才会被覆盖。'].filter(Boolean).join('\n')))return
  load(d)
  mark()
  if(usingMenu)notice('已保留品名、编号、团价和成本。开团前请核实价格并填写本次库存、产能、费用与目标。')
  window.scrollTo(0,0)
}
$('reuse').onclick=()=>{
  try{start({items:Batch.reusable(read().items)},true)}
  catch(e){alert(e.message)}
}
$('menuExport').onclick=()=>{
  try{
    const payload=Batch.encodeMenu(read().items)
    const link=node('a')
    link.href=URL.createObjectURL(new Blob([payload],{type:'application/json'}))
    link.download='coubei-menu.local.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),5000)
    $('menuInfo').textContent='已请求下载。菜单含成本，请确认文件已保存到私有位置。'
  }catch(e){$('menuInfo').textContent=e.message}
}
$('menuChoose').onclick=()=>$('menuFile').click()
$('menuFile').onchange=async e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(!file)return
  try{
    if(file.size>32768)throw Error('文件过大，请选择凑杯导出的菜单文件')
    const d=Batch.decodeMenu(await file.text())
    start(d,true)
  }catch(err){$('menuInfo').textContent='未替换当前团单。'+err.message}
}
$('blank').onclick=()=>start({items:[{id:'A'}],fee:'0',goal:'0'})
$('reset').onclick=()=>start(example())
function unchanged(){
  if(localStorage.getItem(storeKey)===savedVersion)return true
  const explanation='本机存档已被另一个页面更改。为保留对方进度，已停止操作。请下载当前交付备份或另存未保存的修改，再刷新页面。'
  notice(explanation)
  alert(explanation)
  return false
}
$('save').onclick=()=>{
  try{
    if(!unchanged())return
    const next=JSON.stringify({input:read(),locked:!!locked,done:[...done],ledger})
    localStorage.setItem(storeKey,next)
    savedVersion=next
    dirty=false
    $('state').textContent='已保存 · '+new Date().toLocaleTimeString()
    notice('')
  }catch{alert('本机存储不可用，未保存。交付时请下载交付备份。')}
}
$('remove').onclick=()=>{
  if(!confirm('仅删除本机存档？页面仍保留当前团单，关闭后无法恢复。'))return
  try{
    if(!unchanged())return
    localStorage.removeItem(storeKey)
    savedVersion=null
    mark()
    $('state').textContent='存档已删除，页面内容仍在'
  }
  catch{alert('删除失败，请检查浏览器存储设置')}
}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}})
load(example())
$('state').textContent='示例团单 · 尚未保存'
try{
  savedVersion=localStorage.getItem(storeKey)
  const data=JSON.parse(savedVersion||'null')
  if(data){
    if(!Array.isArray(data.input.items)||data.input.items.length>12||!data.input.items.length)throw Error()
    load(data.input)
    if(data.locked){
      locked=Batch.manifest(report)
      const validCodes=new Set(locked.orders.map(o=>o.code))
      if(!Array.isArray(data.done)||!data.done.every(c=>validCodes.has(c)))throw Error()
      done=new Set(data.done)
      const savedLedger=data.ledger===undefined?[]:data.ledger
      Batch.reconcile(locked,savedLedger)
      ledger=savedLedger
      showDelivery()
    }
    $('state').textContent='已恢复上次手动保存的团单'
  }
}catch{
  load(example())
  notice('读取存档失败或存储不可用。现为示例，请勿覆盖待恢复的存档。')
}
