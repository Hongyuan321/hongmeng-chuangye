const test=require('node:test')
const assert=require('node:assert/strict')
const B=require('./batch-core')
const items=[
  {id:'A',name:'奶茶',price:'10',cost:'6.5',stock:'12'},
  {id:'B',name:'绿茶',price:'8',cost:'5',stock:'15'}
]
const d={title:'球赛',pickup:'东门',fee:'5',goal:'10',capacity:'20',items,text:'K1 A2 B1\nK2 A3\nK3 B2'}
const calc=part=>B.analyze({...d,...part})
test('ingredient, unit and income conservation',()=>{
  const r=calc()
  assert.equal(r.units,8)
  assert.deepEqual(r.rows.map(i=>i.qty),[5,3])
  assert.equal(r.sales,7400)
  assert.equal(r.balance,2150)
  assert.equal(r.sales,r.orders.reduce((a,o)=>a+o.total,0))
  assert.equal(r.balance,r.orders.reduce((a,o)=>a+o.margin,-500))
})
test('mixed input formats including fullwidth',()=>{
  const r=calc({text:'1. ｋ１ Ａ２ B1\n2、K2 a×3\n3) K3 b*2'})
  assert.equal(r.balance,2150)
  assert.equal(r.ok,true)
})
test('correction replaces entire order and requires review',()=>{
  const r=calc({text:d.text+'\nk1 b1'})
  assert.equal(r.units,6)
  assert.equal(r.changes.length,1)
  assert.equal(B.publicText(r),'')
  assert.throws(()=>B.manifest(r))
  assert.ok(calc({text:d.text+'\nk1 b1',reviewed:true}).ok)
})
test('cancel, rejoin, reject orphan cancellation',()=>{
  assert.equal(calc({text:d.text+'\nK1 取消',reviewed:true}).units,5)
  assert.equal(calc({text:d.text+'\nK1 取消\nk1 A',reviewed:true}).units,6)
  assert.ok(calc({text:'unknown 取消'}).invalid)
  assert.ok(calc({text:'K1 A\nK1 取消'}).invalid)
})
test('reject malformed rows, personal numbers and ambiguous amounts',()=>{
  for(const s of ['K1 A2 A1','K1 Z1','A A0','K D-1','K A1000','K A2.1','13912345678 B','+1 A','K,','小华 A','K1 B1 备注']){
    const r=calc({text:d.text+'\n'+s})
    assert.equal(r.invalid,true,s)
    assert.equal(B.publicText(r),'')
  }
})
test('blocked stock, capacity or goal never produces customer text',()=>{
  for(const part of [{items:[{...items[0],stock:'4'},items[1]]},{capacity:'7'},{goal:'21.51'}]){
    const r=calc(part)
    assert.equal(r.ok,false)
    assert.equal(B.publicText(r),'')
  }
  assert.equal(calc({goal:'21.50',capacity:'8'}).ok,true)
})
test('internal fields excluded from handoff',()=>{
  const slip=B.manifest(calc())
  assert.doesNotMatch(JSON.stringify(slip),/margin|goal|cost|stock|fee|balance|21\.50|6\.50/)
  assert.doesNotMatch(slip.summary,/K1|K2|K3/)
  assert.equal(slip.orders.length,3)
})
test('pickup count and csv',()=>{
  const slip=B.manifest(calc()), done=new Set(['K1','K1','notpresent'])
  assert.deepEqual(B.progress(slip,done),{count:1,units:3,total:3})
  const csv=B.csv(slip,done)
  assert.equal(csv.charCodeAt(0),65279)
  assert.equal(csv.split('\r\n').length,4)
  assert.equal(csv.match(/已领取/g).length,1)
})
test('reject invalid menu and cents',()=>{
  for (const fee of ['','1.234','1e4','-2','100000'])assert.throws(()=>calc({fee}))
  assert.throws(()=>calc({items:[items[0],items[0]]}))
  assert.throws(()=>calc({capacity:'2.5'}))
  assert.equal(calc({fee:'5.03'}).balance,2147)
})
test('worst dropout matches every nonempty subset across targets',()=>{
  for(let goal=0;goal<=21;goal++){
    const r=calc({goal:String(goal)})
    const mins=[Infinity,Infinity,Infinity]
    for(let mask=0;mask<7;mask++){
      const removed=r.orders.filter((o,i)=>mask&(1<<i))
      mins[removed.length]=Math.min(mins[removed.length],r.balance-removed.reduce((a,o)=>a+o.margin,0))
    }
    assert.equal(r.tolerance,mins.filter(n=>n>=r.goal).length-1)
  }
})
test('maximum uniform discount matches exhaustive orders and cents',()=>{
  const menu=[{...items[0],price:'0.21',cost:'0.08'},{...items[1],price:'0.33',cost:'0.04'}]
  for(let i=1;i<=24;i++){
    const r=calc({items:menu,goal:(i/100).toFixed(2),fee:'0.02',text:'J1 A3\nJ2 B1\nJ3 A B\nJ4 A2 B2'})
    for(let k=0;k<4;k++){
      let expected=null
      for(let discount=0;discount<21;discount++){
        let floor=Infinity
        for(let mask=0;mask<16;mask++){
          const retained=r.orders.filter((o,j)=>!(mask&(1<<j)))
          if(retained.length<4-k)continue
          floor=Math.min(floor,retained.reduce((s,o)=>s+o.margin-o.quantity*discount,-r.fee))
        }
        assert.equal(B.stress(r,k,discount).after,floor)
        if(floor>=r.goal)expected=discount
      }
      assert.equal(B.maxDiscount(r,k)?.discount??null,expected)
    }
  }
})
test('stress preserves public quote and never grants negative discount',()=>{
  const r=calc(), before=B.publicText(r)
  assert.equal(B.maxDiscount(r,2),null)
  assert.equal(B.maxDiscount(r,0).discount,143)
  assert.throws(()=>B.stress(r,3))
  assert.throws(()=>B.stress(r,0,800))
  assert.equal(B.publicText(r),before)
})
test('negative-margin dropout does not worsen worst case',()=>{
  const r=calc({items:[items[0],{...items[1],cost:'8.20'}],goal:'0'})
  assert.ok(B.stress(r,2).ranking.every(x=>x.lost>0))
})

test('one label per cup, ordered by item, omitting completed codes',()=>{
  const r=calc(),all=B.labels(r)
  assert.equal(all.length,r.units)
  assert.equal(all.map(x=>x.id).join(''),'AAAAABBB')
  assert.deepEqual(all.filter(x=>x.code==='K1').map(x=>x.seq),[1,2,3])
  assert.equal(B.labels(r,new Set(['K1'])).length,5)
  assert.equal(B.labels(r,new Set(['K1','K2','K3'])).length,0)
  assert.doesNotMatch(JSON.stringify(all),/cost|price|fee|margin|total/)
  assert.throws(()=>B.labels(calc({capacity:'7'})))
})

test('compare the actual basket including delivery with cent rounding',()=>{
  const r=calc()
  assert.equal(B.compareOffer(r,0,'74.00').needed,0)
  assert.equal(B.compareOffer(r,0,'73.99').price,7392)
  assert.equal(B.compareOffer(r,0,'73.91').needed,2)
  assert.equal(B.compareOffer(r,0,'62.56').possible,true)
  assert.equal(B.compareOffer(r,0,'62.55').possible,false)
  assert.equal(B.compareOffer(r,2,'100').minTotal,null)
  assert.throws(()=>B.compareOffer(r,0,'-1'))
})

test('menu export contains only reusable product data',()=>{
 const payload=B.encodeMenu(items.map(i=>({...i,code:'K01',done:true,pickup:'东门',stock:'99'})))
 assert.doesNotMatch(payload,/K01|done|东门|stock|pickup/)
 const next=B.decodeMenu(payload)
 assert.deepEqual(next.items[0],{id:'A',name:'奶茶',price:'10.00',cost:'6.50'})
 assert.equal(B.encodeMenu(next.items),payload)
})
test('invalid menu never becomes an order',()=>{
 for(const raw of ['bad','null','{}','x'.repeat(32769),...[
  [],null,[null],[items[0],items[0]],[{...items[0],cost:-1}],[{...items[0],price:'0'}],[{...items[0],id:'Z'}]
 ].map(items=>JSON.stringify({format:'coubei-menu-1',items}))])assert.throws(()=>B.decodeMenu(raw))
 const d=B.decodeMenu(JSON.stringify({format:'coubei-menu-1',items,pickup:'wrong',text:'J1 A1',reviewed:true}))
 assert.deepEqual(Object.keys(d),['items'])
})

test('customer file excludes private fields, strips markup, embeds one script',()=>{
  const page=B.customerPage({...d,title:'比赛</title><img src=x>',pickup:'<b>东门</b>',text:'PRIVATE K03',goal:'79.67',
    items:[{...items[0],cost:'6.33',name:'红茶</script><script>1</script>'}]})
  assert.doesNotMatch(page,/PRIVATE|K03|79\.67|6\.33|"cost"|"margin"|"stock"|<img |<b>东门/)
  assert.equal(page.match(/<script>/g).length,1)
  assert.match(page,/&lt;b&gt;东门/)
  assert.throws(()=>B.customerPage({...d,title:''}))
})
test('generated order runs offline and parses back to the same amount',async()=>{
  const page=B.customerPage(d)
  const ids=Object.fromEntries([...page.matchAll(/ id="(\w+)"/g)].map(m=>[m[1],{value:'',select(){}}]))
  const document={getElementById:id=>ids[id]}
  let copied=''
  require('node:vm').runInNewContext(page.match(/<script>([\s\S]+?)<\/script>/)[1],
    {document,navigator:{clipboard:{writeText:async s=>{copied=s}}}})
  assert.equal(ids.copy.disabled,true)
  ids.code.value='k05'
  ids.qtyA.value='２'
  ids.qtyB.value='3'
  ids.qtyA.oninput()
  assert.equal(ids.total.textContent,'5 杯 · ¥44.00')
  assert.equal(ids.line.value,'K05 A2 B3 #'+B.revision(d)+':44.00')
  await ids.copy.onclick()
  assert.equal(copied,ids.line.value)
  assert.equal(calc({text:copied}).sales,4400)
  ids.qtyB.value='1.5'
  ids.qtyB.oninput()
  assert.equal(ids.line.value,'')
  ids.qtyB.value=''
  ids.code.value='13912345678'
  ids.code.oninput()
  assert.equal(ids.copy.disabled,true)
})

test('long names are rejected before order export',()=>{
  assert.throws(()=>B.customerPage({...d,items:[{...items[0],name:'茶'.repeat(31)}]}),/品名/)
})

test('public version changes with terms, not private costs or menu order',()=>{
 const key=B.revision(d)
 for(const patch of [{title:'新团'},{pickup:'西门'},{items:[{...items[0],name:'热茶'},items[1]]},{items:[{...items[0],price:'11'},items[1]]}])
   assert.notEqual(B.revision({...d,...patch}),key)
 assert.equal(B.revision({...d,items:[items[1],{...items[0],cost:'1',price:'10.00',stock:'3'}]}),key)
})
test('stale page and changed amount block publication even after review',()=>{
 const text='K1 A2 B3 #'+B.revision(d)+':44.00'
 assert.ok(calc({text,strict:true}).ok)
 for(const r of [calc({text,pickup:'西门',reviewed:true}),calc({text:text.replace('A2','A3')}),calc({text:text.slice(0,-1)})]){
  assert.equal(r.invalid,true)
  assert.equal(B.publicText(r),'')
 }
 assert.equal(calc({strict:true}).ok,false)
 assert.equal(calc({strict:true,text:text+'\nK2 A1'}).ok,false)
 assert.ok(calc({strict:true,reviewed:true,text:'K1 A1 #00000000:10.00\n'+text}).ok)
})

test('handoff backup preserves visible amounts without cancelled rows or stale revisions',()=>{
 const order={...d,text:'OLD A1\nOLD 取消\nK1 A1\n'+d.text,reviewed:true}
 const json=B.backup(order,new Set(['K2']))
 assert.doesNotMatch(json,/OLD|取消|reviewed/)
 const restored=B.restore(json)
 assert.deepEqual(restored.done,['K2'])
 assert.equal(B.publicText(B.analyze(restored.input)),B.publicText(B.analyze(order)))
 assert.equal(B.labels(B.analyze(restored.input),new Set(restored.done)).length,5)
})
test('handoff rejects stale amounts, unknown codes, duplicates and menu files',()=>{
 const raw=B.backup(d,new Set(['K1']))
 const parsed=JSON.parse(raw)
 for(const change of [{done:['other']},{done:['K1','K1']},{version:'x'},{units:0},{balance:0},{sales:0},{savedAt:'bad'}])
   assert.throws(()=>B.restore(JSON.stringify({...parsed,...change})))
 for(const other of [B.encodeMenu(items),'corrupt',null,'x'.repeat(300001)])assert.throws(()=>B.restore(other))
})
test('strict orders retain their original verification status after backup',()=>{
 const order={...d,strict:true,text:'K1 A2 B3 #'+B.revision(d)+':44.00'}
 const restored=B.restore(B.backup(order,new Set()))
 assert.equal(restored.input.strict,true)
 assert.equal(B.analyze(restored.input).manual.length,0)
})

test('money uses cents and rejects negative, exponent and fractional-cent entries',()=>{
 assert.equal(B.readAmount('2.01'),201)
 for(const v of ['','2.999','-1','1e2','0x10'])assert.throws(()=>B.readAmount(v))
})
test('overpayment and shortfall cannot cancel at aggregate level',()=>{
 const slip=B.manifest(calc())
 const entries=slip.orders.slice(0,2).map((o,i)=>({code:o.code,received:o.total+(i?100:-100),refunded:0,reduction:0}))
 const {totals:t}=B.reconcile(slip,entries)
 assert.equal(t.short,100)
 assert.equal(t.over,100)
 assert.equal(t.unknown,1)
 assert.equal(t.unchecked,1600)
 assert.equal(t.settled,0)
})
test('refund, agreed reduction and pickup stay independent',()=>{
 const slip=B.manifest(calc())
 const entries=[{code:'K1',received:2800,refunded:800,reduction:800}]
 const r=B.reconcile(slip,entries)
 assert.equal(r.totals.net,2000)
 assert.equal(r.totals.settled,1)
 const csv=B.ledgerCSV(slip,new Set(['K2']),entries)
 assert.match(csv,/"K1","待领取","28.00","8.00","20.00","28.00","8.00","20.00"/)
 assert.match(csv,/"K2","已领取","30.00","","","","","","","","未核对"/)
 assert.doesNotMatch(B.csv(slip,new Set()),/退款|减免|已核平/)
})
test('invalid or duplicate receipts are rejected',()=>{
 const slip=B.manifest(calc()),entry={code:'K1',received:100,refunded:0,reduction:0}
 for(const x of [{code:'Z'},{reduction:2801},{received:-1},{refunded:101},{received:1.5}]){
   assert.throws(()=>B.reconcile(slip,[{...entry,...x}]))
 }
 assert.throws(()=>B.reconcile(slip,[entry,entry]))
})
test('v2 backup verifies ledger totals, v1 never assumes payment',()=>{
 const ledger=[{code:'K2',received:3000,refunded:200,reduction:200}]
 const json=B.backup(d,new Set(['K1']),ledger)
 assert.deepEqual(B.restore(json).ledger,ledger)
 const corrupt=JSON.parse(json)
 corrupt.ledger[0].received++
 assert.throws(()=>B.restore(JSON.stringify(corrupt)))
 delete corrupt.ledger
 delete corrupt.totals
 corrupt.format='coubei-handoff-1'
 assert.equal(B.restore(JSON.stringify(corrupt)).totals.unknown,3)
})

test('single group receipt cannot be counted again on any pickup code',()=>{
 const slip=B.manifest(calc()),all={code:'@GROUP',received:7400,refunded:100,reduction:100}
 const r=B.reconcile(slip,[all])
 assert.equal(r.group,true)
 assert.equal(r.rows.length,1)
 assert.equal(r.totals.net,7300)
 assert.equal(r.totals.settled,1)
 assert.throws(()=>B.reconcile(slip,[all,{...all,code:'K1'}]))
 const csv=B.ledgerCSV(slip,new Set(['K1']),[all])
 assert.equal(csv.split('\r\n').length,2)
 assert.match(csv,/整团.*1\/3 单已领/)
 assert.doesNotMatch(csv,/@GROUP/)
 assert.deepEqual(B.restore(B.backup(d,new Set(['K1']),[all])).ledger,[all])
})
